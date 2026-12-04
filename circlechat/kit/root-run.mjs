// What root runs, and the lines in it that reach a program in Homebrew's folder as root, for
// kit/root-tools.test.mjs. Homebrew's folder, /opt/homebrew/bin, belongs to the account that installed
// Homebrew, so that account could change any program there. Root reaches a program there only as
// another account, through sudo -u, such as docker as the RecursicaChat server's account.
//
// rootRun finds each script and LaunchDaemon root runs, four ways:
//   1. a LaunchDaemon template whose UserName is root, and the script the job runs
//   2. a unit the kit installs for root (install_unit ... root), and each kit script in its command
//   3. a script that tests whether root runs the script ([ "$(id -u)" = 0 ] or -eq 0)
//   4. each root-owned copy of a kit script (cluster/root-copies.mjs ROOT_COPIES)
import fs from "node:fs";
import path from "node:path";
import { ROOT_COPIES } from "../cluster/root-copies.mjs";

/** Every file under circlechat/ with one of the endings, node_modules left out. */
function filesEnding(dir, endings, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) filesEnding(f, endings, out);
    else if (endings.some((x) => e.name.endsWith(x))) out.push(f);
  }
  return out;
}
const read = (f) => fs.readFileSync(f, "utf8");
// A line that ends in a backslash goes on in the next line.
const joined = (text) => text.replace(/\\\n/g, " ");

/** The scripts and LaunchDaemons root runs, by each of the four ways, in the kit's circlechat folder. */
export function rootRun(kit) {
  const shells = filesEnding(kit, [".sh"]);
  const plists = filesEnding(kit, [".plist"]);
  const by = { daemons: new Set(), daemonScripts: new Set(), units: new Set(), guards: new Set(), copies: new Set() };
  // 1. LaunchDaemons that run as root, and the script each runs, beside the template.
  for (const p of plists) {
    const t = read(p);
    if (!/<key>UserName<\/key>\s*<string>root<\/string>/.test(t)) continue;
    by.daemons.add(p);
    for (const [, s] of t.matchAll(/<string>([^<]+\.sh)<\/string>/g)) {
      const f = path.join(path.dirname(p), path.basename(s));
      if (fs.existsSync(f)) by.daemonScripts.add(f);
    }
  }
  // 2. Units the kit installs for root: install_unit NAME "COMMAND" WORKDIR root ...
  for (const f of shells) {
    for (const [, cmd] of joined(read(f)).matchAll(/install_unit\s+\S+\s+"((?:[^"\\]|\\.)*)"\s+\S+\s+root\b/g)) {
      for (const [, s] of cmd.matchAll(/\bcirclechat\/([\w./-]+\.sh)\b/g)) by.units.add(path.join(kit, s));
      for (const [, s] of cmd.matchAll(/\$HERE\/([\w./-]+\.sh)\b/g)) by.units.add(path.join(path.dirname(f), s));
    }
  }
  // 3. Scripts that test whether root runs them.
  for (const f of shells) if (/\[ "\$\(id -u\)" (=|-eq) 0 \]/.test(read(f))) by.guards.add(f);
  // 4. Root-owned copies of kit scripts.
  for (const c of ROOT_COPIES) by.copies.add(path.join(kit, c.src.replace(/^circlechat\//, "")));
  const scripts = new Set([...by.daemonScripts, ...by.units, ...by.guards, ...by.copies].filter((f) => fs.existsSync(f)));
  return { by, scripts: [...scripts].sort(), daemons: [...by.daemons].sort() };
}

/**
 * The lines of a script or LaunchDaemon that reach a program in Homebrew's folder as root: a
 * program's path, or a PATH that holds the folder. Each one passes only after sudo -u in the same
 * command. A line that only sets variables to Homebrew programs passes when every use of each
 * variable runs through sudo -u: on a line with sudo -u, after a function whose body runs sudo -u,
 * or in a [ -x ] test, which runs nothing. Comments are skipped.
 */
export function homebrewProblems(text) {
  const lines = joined(text).split("\n").filter((l) => !/^\s*(#|<!--)/.test(l));
  const helpers = new Set(lines.map((l) => /^\s*([A-Za-z_]\w*)\(\)\s*\{.*\bsudo -u\b/.exec(l)?.[1]).filter(Boolean));
  const homebrew = /\/opt\/homebrew\/bin\/[\w.-]+|\b\w*PATH\w*=[^\s;]*\/opt\/homebrew\/bin|<string>[^<]*\/opt\/homebrew\/bin/g;
  // The text of the command an index is in: from the last ; & | or ( before the index.
  const segment = (l, i) => l.slice(Math.max(...[";", "&", "|", "("].map((c) => l.lastIndexOf(c, i - 1))) + 1, i);
  const problems = [];
  const vars = new Set();
  for (const l of lines) {
    const hits = [...l.matchAll(homebrew)];
    if (!hits.length) continue;
    if (/^\s*(\w+=\/opt\/homebrew\/bin\/[\w.-]+\s*)+$/.test(l)) {
      for (const [, v] of l.matchAll(/(\w+)=/g)) vars.add(v);
      continue;
    }
    if (hits.some((m) => !/\bsudo -u\b/.test(segment(l, m.index)))) problems.push(l.trim());
  }
  for (const v of vars) {
    for (const l of lines) {
      for (const m of l.matchAll(new RegExp(`\\$\\{?${v}\\b`, "g"))) {
        const before = segment(l, m.index);
        const first = before.replace(/^[\s{})]+/, "").replace(/^((do|then|else|if|while|until|!)\s+)+/, "").split(/\s/)[0];
        if (/\bsudo -u\b/.test(before) || helpers.has(first) || /\[ -x "?$/.test(before)) continue;
        problems.push(l.trim());
      }
    }
  }
  return [...new Set(problems)];
}

// The folders root's PATH may hold, as written: the system's folders and root's own tools. Root's Node's
// folder, $(dirname "$<node>"), passes too: each script checks the Node is root's alone first.
export const ROOT_ONLY_DIRS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin", "/opt/recursica-tools/bin", "/opt/recursica-tools/lima/bin"];

/** The text after NAME= up to the end of the shell word: quotes and $( ), nested, kept whole. */
function shellWord(l, i) {
  const stack = [];
  let out = "";
  for (; i < l.length; i++) {
    const c = l[i], top = stack.at(-1);
    if (top === "'") { out += c; if (c === "'") stack.pop(); continue; }
    if (c === "\\") { out += c + (l[i + 1] ?? ""); i++; continue; }
    if (c === "$" && l[i + 1] === "(") { stack.push("("); out += "$("; i++; continue; }
    if (top === "(" && c === ")") { stack.pop(); out += c; continue; }
    if (c === '"') { if (top === '"') stack.pop(); else stack.push('"'); out += c; continue; }
    if (c === "'" && top !== '"') { stack.push("'"); out += c; continue; }
    if (!stack.length && /[\s;&|<]/.test(c)) break;
    out += c;
  }
  return out;
}
/** A PATH value's folders: split at each : outside $( ) and quotes, with the quotes around the whole value taken off. */
export function pathParts(value) {
  const v = /^"[^"]*"$|^"\$\(/.test(value) && value.endsWith('"') ? value.slice(1, -1) : value;
  const parts = [];
  let depth = 0, quote = "", cur = "";
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (quote) { cur += c; if (c === quote) quote = ""; continue; }
    if (depth > 0 && (c === '"' || c === "'")) { quote = c; cur += c; continue; }
    if (c === "$" && v[i + 1] === "(") { depth++; cur += "$("; i++; continue; }
    if (c === ")" && depth > 0) depth--;
    if (c === ":" && depth === 0) { parts.push(cur); cur = ""; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

/**
 * The folders of a root PATH in a script or a LaunchDaemon that another account could change: each
 * PATH (or ROOT_PATH) that root's own commands use, so not one after sudo -u in the same command.
 * A folder passes when it is in ROOT_ONLY_DIRS, is root's Node's folder ($(dirname "$<var>")), is
 * root's PATH itself ($PATH, $ROOT_PATH, or the PATH line of /etc/agent-cluster.conf), or is a loop's
 * $d on a line that first checks root_only_path "$d" (not ! root_only_path "$d"). Comments are skipped. Returns "<line>: <folder>".
 */
export function rootPathProblems(text) {
  const lines = text.replace(/\\\n/g, " ").split("\n").filter((l) => !/^\s*(#|<!--)/.test(l));
  const ok = (part, line) => ROOT_ONLY_DIRS.includes(part)
    || /^\$\(dirname "?\$\{?\w+\}?"?\)$/.test(part)
    || /^\$\{?(PATH|ROOT_PATH)\}?$/.test(part)
    || /^\$\(sed -n 's\/\^PATH=\/\/p' /.test(part)
    || (part === "$d" && /(?<!!\s*)\broot_only_path "\$d" &&/.test(line));
  const problems = [];
  for (const l of lines) {
    for (const m of l.matchAll(/(?<![\w^/-])(ROOT_PATH|PATH)=|<key>PATH<\/key>\s*<string>([^<]*)<\/string>/g)) {
      const before = l.slice(Math.max(...[";", "&", "|", "("].map((c) => l.lastIndexOf(c, m.index - 1))) + 1, m.index);
      if (/\bsudo -u\b/.test(before)) continue;
      const value = m[2] ?? shellWord(l, m.index + m[0].length);
      for (const part of pathParts(value)) if (!ok(part, l)) problems.push(`${l.trim()}: ${part}`);
    }
  }
  return problems;
}
