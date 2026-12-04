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
