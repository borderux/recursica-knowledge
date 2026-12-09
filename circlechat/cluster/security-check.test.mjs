// The nightly security check (security-check.mjs), with a file system, commands and answers in
// memory. No test runs as root, reads the computer's own files, runs pfctl or reaches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ACCEPT, BASELINE, PF_BASE, PF_CONF, PF_MAIN_SH, REQUIRED_JOBS, ROOT_RUSTDESK, RUSTDESK_TOML, SCRIPT,
  accept, capped, chainProblems, checkFirewall, checkHome, checkOllamaRustdesk, checkRootCopies, checkRootPath,
  allowedServe, checkRootTools, checkSealed, checkServe, compareServe, environmentServices, hashChanges, homebrewIn, listeners, main, nightly,
  normalizePfRules, ollamaCloud, readBaseline, readConf, readSite, ruleDiff, runChecks, securePath, serveEntries, slackText,
  statusDetail, treeOwnership, writeBaseline,
} from "./security-check.mjs";
import { ROOT_TOOLS, treeHash, treeLines } from "../kit/root-tools.mjs";
import { serveListErrors } from "../kit/render.mjs";

const sha = (t) => createHash("sha256").update(t).digest("hex");
const C1 = "1".repeat(40), C2 = "2".repeat(40), C3 = "3".repeat(40);
const NODE = "/opt/node/v24.0.0/bin/node";
const HOME = "/Users/person-a";
const CONF_TEXT = `COMPUTER=node-a\nOWNER=person-a\nOWNER_HOME=${HOME}\nKIT_REPO=acme/kit\nPATH=/opt/node/v24.0.0/bin:/usr/bin:/bin\n`;

// A file system in memory. Each entry: { file: <text> } or { dir: true } or { link: <target> }, with
// uid, gid and mode (root:wheel, 644 or 755, by default). Each folder above an entry is made too.
function fakeFs(entries = {}) {
  const map = new Map();
  const put = (p, e) => map.set(p, { uid: 0, gid: 0, mode: e.file !== undefined ? 0o644 : 0o755, ...e });
  for (const [p, e] of Object.entries(entries)) {
    put(p, e);
    for (let d = path.dirname(p); ; d = path.dirname(d)) {
      if (!map.has(d)) put(d, { dir: true });
      if (d === "/") break;
    }
  }
  if (!map.has("/")) put("/", { dir: true });
  const err = (code, p) => Object.assign(new Error(`${code}: ${p}`), { code });
  const get = (p) => { const e = map.get(path.resolve(p)); if (!e) throw err("ENOENT", p); return e; };
  const stat = (e) => ({
    uid: e.uid, gid: e.gid, mode: (e.dir ? 0o040000 : e.link !== undefined ? 0o120000 : 0o100000) | e.mode,
    isFile: () => e.file !== undefined, isDirectory: () => Boolean(e.dir), isSymbolicLink: () => e.link !== undefined,
  });
  const writes = [];
  const refuse = (name) => (...a) => { writes.push([name, ...a]); throw err("EROFS", a[0]); };
  return {
    map, writes,
    lstatSync: (p) => stat(get(p)),
    readdirSync: (p) => {
      const e = get(p);
      if (!e.dir) throw err("ENOTDIR", p);
      if (e.unreadable) throw err("EACCES", p);
      const d = path.resolve(p);
      return [...map.keys()].filter((k) => k !== "/" && path.dirname(k) === d).map((k) => path.basename(k)).sort();
    },
    readFileSync: (p, enc) => {
      const e = get(p);
      if (e.unreadable) throw err("EACCES", p);
      if (e.file === undefined) throw err("EISDIR", p);
      const b = Buffer.from(e.file);
      return enc ? b.toString(enc) : b;
    },
    readlinkSync: (p) => { const e = get(p); if (e.link === undefined) throw err("EINVAL", p); return e.link; },
    // The nightly run writes nothing: every write is refused and recorded.
    openSync: refuse("openSync"), writeFileSync: refuse("writeFileSync"), renameSync: refuse("renameSync"), mkdirSync: refuse("mkdirSync"),
  };
}

// Commands in memory: the first pattern that matches the command line gives the result.
function fakeRun(table = []) {
  const calls = [];
  const run = (cmd, args, opts = {}) => {
    const line = [cmd, ...args].join(" ");
    calls.push({ line, opts });
    for (const [re, res] of table) if (re.test(line)) return { status: 0, stdout: "", stderr: "", error: null, ...(typeof res === "function" ? res(line, opts) : res) };
    return { status: 127, stdout: "", stderr: "no such command in the test", error: null };
  };
  run.calls = calls;
  return run;
}

const system = (fsx, run = fakeRun(), more = {}) => ({
  fs: fsx, run, arch: "arm64", node: NODE, here: "/opt/recursica-kit/current/circlechat/cluster",
  fetch: async () => { throw new Error("no network in the tests"); },
  verify: async () => ({ ok: true }), kitRepo: () => ({ repo: "acme/kit" }),
  ...more,
});
const confFile = (text = CONF_TEXT, extra = {}) => ({ "/etc/agent-cluster.conf": { file: text, ...extra } });
const ctxOf = (fsx, run, more = {}) => {
  const sys = system(fsx, run, more.sys);
  const conf = readConf(fsx);
  return { sys, conf, site: more.site ?? readSite(fsx, conf), baseline: more.baseline ?? readBaseline(fsx) };
};

// --- The cluster's settings, and ownership --------------------------------------------------------

test("readConf: only a plain file of root's, with one owner other than root and a full home path", () => {
  assert.equal(readConf(fakeFs(confFile())).values.OWNER, "person-a");
  assert.match(readConf(fakeFs()).problem, /is missing/);
  assert.match(readConf(fakeFs(confFile(CONF_TEXT, { mode: 0o664 }))).problem, /not root's alone/);
  assert.match(readConf(fakeFs(confFile(CONF_TEXT, { uid: 501 }))).problem, /not root's alone/);
  assert.match(readConf(fakeFs({ "/etc/agent-cluster.conf": { link: "/tmp/x" } })).problem, /not a plain file/);
  assert.match(readConf(fakeFs(confFile(`${CONF_TEXT}OWNER=admin-b\n`))).problem, /one OWNER= line/);
  assert.match(readConf(fakeFs(confFile(CONF_TEXT.replace("OWNER=person-a", "OWNER=root")))).problem, /names root/);
  assert.match(readConf(fakeFs(confFile(CONF_TEXT.replace(`OWNER_HOME=${HOME}`, "OWNER_HOME=home")))).problem, /OWNER_HOME/);
});

test("chainProblems and treeOwnership: a link, another owner, group or other write, and group wheel", () => {
  const f = fakeFs({
    "/opt/a/b": { dir: true }, "/opt/l": { link: "/opt/a" }, "/opt/w": { dir: true, mode: 0o775 },
    "/opt/t/x": { file: "x", gid: 20 }, "/opt/t/y": { file: "y", mode: 0o646 }, "/opt/t/z": { file: "z", uid: 501 }, "/opt/t/ok": { file: "ok" },
  });
  assert.deepEqual(chainProblems("/opt/a/b", f), []);
  assert.deepEqual(chainProblems("/opt/l", f), ["/opt/l is a link"]);
  assert.deepEqual(chainProblems("/opt/w", f), ["/opt/w can be changed by its group"]);
  assert.deepEqual(chainProblems("/opt/none", f), ["/opt/none is missing"]);
  const w = treeOwnership("/opt/t", f, { gid: true });
  assert.equal(w.count, 4);
  assert.deepEqual(w.problems, ["/opt/t/x is not in group wheel", "/opt/t/y can be changed by any account", "/opt/t/z is not root's"]);
  assert.deepEqual(treeOwnership("/opt/t", f).problems, ["/opt/t/y can be changed by any account", "/opt/t/z is not root's"]);
  assert.deepEqual(capped(["a", "b", "c", "d", "e"]), ["a", "b", "c", "and 2 more; the list is in root's log"]);
});

// --- 1. Root's PATH and root's jobs ---------------------------------------------------------------

const plutil = (jobs) => [/^\/usr\/bin\/plutil /, (line) => {
  const f = line.split(" ").at(-1);
  return f in jobs ? (jobs[f] === null ? { status: 1, stderr: "invalid" } : { stdout: JSON.stringify(jobs[f]) }) : { status: 1 };
}];
const DAEMON = (n) => `/Library/LaunchDaemons/${n}.plist`;

// The required jobs: the gateway health check's LaunchDaemon, and its last run, recorded an hour ago.
const CHECK_NOW = Date.parse("2026-12-08T12:00:00Z");
const HEALTH = DAEMON("io.recursica.cluster-gateway-health");
const HEALTH_JOB = { Label: "io.recursica.cluster-gateway-health", UserName: "root", ProgramArguments: ["/bin/bash", "-c", "exec x"] };
const healthRan = (at = CHECK_NOW - 3600_000) => ({ "/var/lib/agent-cluster/jobs/gateway-health.json": { file: JSON.stringify({ ok: true, at, detail: "x" }) } });

test("check 1 passes: root's PATH holds only root's folders, no root job names Homebrew's folder, and each required job is there and ran", () => {
  const f = fakeFs({ ...confFile(), "/opt/node/v24.0.0/bin": { dir: true }, "/usr/bin": { dir: true }, "/bin": { dir: true },
    [DAEMON("io.example.a")]: { file: "" }, [DAEMON("io.example.b")]: { file: "" }, [DAEMON("io.example.c")]: { file: "" }, [HEALTH]: { file: "" }, ...healthRan() });
  const run = fakeRun([plutil({
    [HEALTH]: HEALTH_JOB,
    [DAEMON("io.example.a")]: { Label: "a", ProgramArguments: ["/bin/bash", "-lc", "exec /opt/node/v24.0.0/bin/node x.mjs"], EnvironmentVariables: { HOME: "/var/root" } },
    [DAEMON("io.example.b")]: { Label: "b", UserName: "root", Program: "/usr/bin/true" },
    // Another account's job may name Homebrew's folder.
    [DAEMON("io.example.c")]: { Label: "c", UserName: "person-a", Program: "/opt/homebrew/bin/ollama" },
  })]);
  const r = checkRootPath({ ...ctxOf(f, run), now: CHECK_NOW });
  assert.deepEqual(r.failures, []);
  assert.equal(r.covered, 3 + 3 + REQUIRED_JOBS.length);
  assert.ok(run.calls.every((c) => c.opts.timeout > 0), "every command has a time limit");
});

test("check 1 fails: a folder another account can change, a link, Homebrew's folder in a root job, and an unreadable job", () => {
  const f = fakeFs({ ...confFile(CONF_TEXT.replace("PATH=/opt/node/v24.0.0/bin:/usr/bin:/bin", "PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin")),
    "/opt/homebrew/bin": { dir: true, uid: 501 }, "/usr/local/bin": { link: "/usr/bin" }, "/usr/bin": { dir: true },
    [DAEMON("io.example.a")]: { file: "" }, [DAEMON("io.example.b")]: { file: "" }, [DAEMON("io.example.c")]: { file: "" } });
  const run = fakeRun([plutil({
    [DAEMON("io.example.a")]: { Label: "a", Program: "/opt/homebrew/bin/tool", EnvironmentVariables: { PATH: "/opt/homebrew/bin:/usr/bin" } },
    [DAEMON("io.example.b")]: { Label: "b", ProgramArguments: ["/bin/sh", "-c", "/opt/homebrew/bin/x"] },
    [DAEMON("io.example.c")]: null,
  })]);
  const r = checkRootPath(ctxOf(f, run));
  assert.ok(r.failures.includes("root's PATH: /opt/homebrew/bin is not root's"), r.failures.join("\n"));
  assert.ok(r.failures.includes("root's PATH: /usr/local/bin is a link"));
  assert.ok(r.failures.includes(`${DAEMON("io.example.a")} runs as root with Homebrew's folder in its program and its PATH`));
  assert.ok(r.failures.includes(`${DAEMON("io.example.b")} runs as root with Homebrew's folder in an argument`));
  assert.ok(r.failures.includes(`${DAEMON("io.example.c")} could not be read`));
  assert.deepEqual(homebrewIn({ Program: "/usr/bin/true" }), []);
  // Two PATH lines, or none, fail.
  const two = checkRootPath(ctxOf(fakeFs(confFile(`${CONF_TEXT}PATH=/usr/bin\n`)), fakeRun()));
  assert.ok(two.failures.includes("/etc/agent-cluster.conf must hold one PATH= line, not 2"));
});

test("check 1 fails for a required job that is gone, runs as another account, never ran, or stopped running", () => {
  const paths = { ...confFile(), "/usr/bin": { dir: true }, "/bin": { dir: true }, "/Library/LaunchDaemons": { dir: true } };
  const conf = CONF_TEXT.replace("PATH=/opt/node/v24.0.0/bin:/usr/bin:/bin", "PATH=/usr/bin:/bin");
  const one = (files, job = HEALTH_JOB) => checkRootPath({ ...ctxOf(fakeFs({ ...paths, ...confFile(conf), ...files }), fakeRun([plutil({ [HEALTH]: job })])), now: CHECK_NOW }).failures;
  assert.deepEqual(one(healthRan()), ["the gateway health check's job is missing: no /Library/LaunchDaemons/io.recursica.cluster-gateway-health.plist"]);
  assert.deepEqual(one({ [HEALTH]: { file: "" }, ...healthRan() }, { ...HEALTH_JOB, UserName: "person-a" }), [`${HEALTH} does not run as root`]);
  assert.deepEqual(one({ [HEALTH]: { file: "" } }), ["the gateway health check has recorded no run in /var/lib/agent-cluster/jobs"]);
  assert.deepEqual(one({ [HEALTH]: { file: "" }, ...healthRan(CHECK_NOW - 5 * 3600_000) }), ["the gateway health check last recorded a run 5 hours ago, at 2026-12-08T07:00:00.000Z"]);
  // Within the hour plus 3 hours, the job is fine.
  assert.deepEqual(one({ [HEALTH]: { file: "" }, ...healthRan(CHECK_NOW - 4 * 3600_000 + 60_000) }), []);
  assert.deepEqual(REQUIRED_JOBS.map((j) => j.label), ["io.recursica.cluster-gateway-health"]);
});

// --- 2. Root's tools ------------------------------------------------------------------------------

test("check 2: each tool matches its archive pin and program pin, and every entry is root:wheel with no group or other write", () => {
  const files = {
    "/opt/recursica-tools/bin/one": { file: "program one", mode: 0o755 },
    "/opt/recursica-tools/one.sha256": { file: `${sha("archive one")}\n` },
    "/opt/recursica-tools/tr/bin/tool": { file: "tool", mode: 0o755 },
    "/opt/recursica-tools/tr/share/t": { link: "../bin/tool" },
    "/opt/recursica-tools/tr.sha256": { file: `${sha("archive tr")}\n` },
  };
  const tree = treeHash("/opt/recursica-tools/tr", fakeFs(files));
  const tools = {
    one: { kind: "file", archives: { arm64: { sha256: sha("archive one"), program: sha("program one") } } },
    tr: { kind: "tree", archives: { arm64: { sha256: sha("archive tr"), tree } } },
  };
  const ok = checkRootTools({ ...ctxOf(fakeFs(files), fakeRun()), tools });
  assert.deepEqual(ok.failures, []);
  assert.equal(ok.covered, 2 + 9, "two tools and nine entries");

  const bad = fakeFs({ ...files,
    "/opt/recursica-tools/bin/one": { file: "changed", mode: 0o755 },
    "/opt/recursica-tools/tr.sha256": { file: `${sha("older")}\n` },
    "/opt/recursica-tools/tr/bin/tool": { file: "tool changed", mode: 0o775, gid: 20 },
  });
  const r = checkRootTools({ ...ctxOf(bad, fakeRun()), tools });
  assert.ok(r.failures.includes(`/opt/recursica-tools/bin/one has hash ${sha("changed").slice(0, 12)}, and the pin is ${sha("program one").slice(0, 12)}`), r.failures.join("\n"));
  assert.ok(r.failures.includes(`/opt/recursica-tools/tr.sha256 records archive ${sha("older").slice(0, 12)}, and the pin is ${sha("archive tr").slice(0, 12)}`));
  assert.ok(r.failures.some((l) => /^\/opt\/recursica-tools\/tr has tree hash [0-9a-f]{12}, and the pin is/.test(l)));
  assert.ok(r.failures.includes("/opt/recursica-tools/tr/bin/tool is not in group wheel"));
  assert.ok(r.failures.includes("/opt/recursica-tools/tr/bin/tool can be changed by its group"));
  assert.match(checkRootTools({ ...ctxOf(fakeFs(files), fakeRun(), { sys: { arch: "ppc" } }), tools }).failures[0], /pins no tools for this chip/);
});

test("root-tools.mjs pins a program hash, or Lima's tree hash, for every tool on both chips", () => {
  for (const [name, t] of Object.entries(ROOT_TOOLS)) {
    for (const arch of ["arm64", "amd64"]) {
      const a = t.archives[arch];
      if (t.kind === "tree") { assert.match(a.tree, /^[0-9a-f]{64}$/, `${name} ${arch}`); assert.equal(a.program, undefined); }
      else { assert.match(a.program, /^[0-9a-f]{64}$/, `${name} ${arch}`); assert.equal(a.tree, undefined); }
    }
  }
  // Colima's archive is the program itself.
  for (const arch of ["arm64", "amd64"]) assert.equal(ROOT_TOOLS.colima.archives[arch].program, ROOT_TOOLS.colima.archives[arch].sha256);
});

test("treeLines and treeHash: each entry by name, depth first, links by target, files by hash", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tree-hash-"));
  fs.mkdirSync(path.join(dir, "bin"));
  fs.mkdirSync(path.join(dir, "share/lima"), { recursive: true });
  fs.writeFileSync(path.join(dir, "bin/limactl"), "limactl");
  fs.writeFileSync(path.join(dir, "share/lima/a.yaml"), "a: 1\n");
  fs.writeFileSync(path.join(dir, "README"), "read me");
  fs.symlinkSync("../bin/limactl", path.join(dir, "share/limactl"));
  const lines = [
    `F ${sha("read me")} README`,
    "D bin",
    `F ${sha("limactl")} bin/limactl`,
    "D share",
    "D share/lima",
    `F ${sha("a: 1\n")} share/lima/a.yaml`,
    "L ../bin/limactl share/limactl",
  ];
  assert.deepEqual(treeLines(dir), lines);
  assert.equal(treeHash(dir), sha(lines.join("\n") + "\n"));
  fs.writeFileSync(path.join(dir, "bin/limactl"), "changed");
  assert.notEqual(treeHash(dir), sha(lines.join("\n") + "\n"));
  fs.rmSync(dir, { recursive: true });
});

// --- 3. The firewall ------------------------------------------------------------------------------

// pfctl -a agentguard -nvf pf-base.conf: macros and tables first, then the rules.
const PF_READ = [
  'physical_if = "{ en0 en1 }"',
  "table <blocked> persist",
  "table <allowed> persist",
  "pass quick on lo0 all no state",
  "block drop in log quick from <blocked> to any",
  "block drop in log quick on en0 inet from 100.64.0.0/10 to any",
  "pass in quick inet from 100.64.0.0/10 to any flags S/SA keep state",
  "block drop in log all",
  "pass out all flags S/SA keep state",
].join("\n");
// pfctl -a agentguard -sr -v: pfctl's notes, rule numbers, counters, a label and odd spacing.
const PF_LOADED = [
  "No ALTQ support in kernel",
  "ALTQ related functions disabled",
  "@0 pass quick on lo0 all no state",
  "  [ Evaluations: 120       Packets: 0         Bytes: 0           States: 0     ]",
  "  [ Inserted: uid 0 pid 1 State Creations: 0     ]",
  "@1 block drop in log quick from <blocked> to any label \"guard\"",
  "@2 block drop in log quick on en0 inet  from 100.64.0.0/10 to any",
  "",
  "@3 pass in quick inet from 100.64.0.0/10 to any flags S/SA keep state",
  "@4 block drop in log all",
  "@5 pass out all flags S/SA keep state",
].join("\n");
const PF_CONF_TEXT = "scrub-anchor \"com.apple/*\"\nanchor \"com.apple/*\"\nload anchor \"com.apple\" from \"/etc/pf.anchors/com.apple\"\nanchor \"agentguard\"\n";

test("normalizePfRules: pfctl's notes, counters, rule numbers, labels, macros, tables and spacing go; the rules stay in order", () => {
  const want = [
    "pass quick on lo0 all no state",
    "block drop in log quick from <blocked> to any",
    "block drop in log quick on en0 inet from 100.64.0.0/10 to any",
    "pass in quick inet from 100.64.0.0/10 to any flags S/SA keep state",
    "block drop in log all",
    "pass out all flags S/SA keep state",
  ];
  assert.deepEqual(normalizePfRules(PF_READ), want);
  assert.deepEqual(normalizePfRules(PF_LOADED), want);
  assert.deepEqual(normalizePfRules("pfctl: Use of -f option, could result in flushing of rules\npresent in the main ruleset added by the system at startup.\nSee /etc/pf.conf for further details.\n\n"), []);
  assert.deepEqual(ruleDiff(["a", "b"], ["b", "a"]), { missing: [], extra: [], sameOrder: false });
  assert.deepEqual(ruleDiff(["a", "b", "b"], ["a", "b", "c"]), { missing: ["b"], extra: ["c"], sameOrder: false });
});

const pfRun = (over = {}) => fakeRun([
  [/pfctl -s info$/, over.info ?? { stdout: "Status: Enabled for 3 days 01:02:03           Debug: Urgent\n" }],
  [/pfctl -sr$/, over.main ?? { stdout: 'scrub-anchor "com.apple/*" all fragment reassemble\nanchor "com.apple/*" all\nanchor "agentguard" all\n' }],
  [/pfctl -a agentguard -sr$/, over.loaded ?? { stdout: PF_LOADED }],
  [new RegExp(`pfctl -a agentguard -nvf ${PF_BASE}$`), over.read ?? { stdout: PF_READ, stderr: "pfctl: Use of -f option\n" }],
  [new RegExp(`/bin/bash ${PF_MAIN_SH}$`), over.made ?? ((line, opts) => ({ stdout: String(opts.input) }))],
]);
const pfFiles = (conf = PF_CONF_TEXT, baseline = { "pf-conf": { [PF_CONF]: sha(PF_CONF_TEXT) } }) =>
  fakeFs({ [PF_CONF]: { file: conf }, ...(baseline ? { [BASELINE]: { file: JSON.stringify(baseline), mode: 0o600 } } : {}) });

test("check 3 passes: pf on, the anchor used and holding pf-base.conf's rules, pf.conf accepted and loading the anchor", () => {
  const run = pfRun();
  const r = checkFirewall(ctxOf(pfFiles(), run));
  assert.deepEqual(r.failures, []);
  assert.equal(r.covered, 6 + 1);
  assert.ok(run.calls.every((c) => c.opts.timeout > 0));
  assert.ok(!run.calls.some((c) => /pfctl (-E|-f|-a agentguard -f)/.test(c.line)), "the check loads no rule");
});

test("check 3 fails: pf off, the anchor unused, other rules, the lockdown rules, a changed pf.conf, no baseline", () => {
  const off = checkFirewall(ctxOf(pfFiles(), pfRun({ info: { stdout: "Status: Disabled\n" }, main: { stdout: 'anchor "com.apple/*" all\n' } })));
  assert.ok(off.failures.includes("pf is not enabled"));
  assert.ok(off.failures.includes("the main rules don't use the agentguard anchor, so none of its rules apply"));
  const other = checkFirewall(ctxOf(pfFiles(), pfRun({ loaded: { stdout: PF_LOADED.replace("@4 block drop in log all\n", "@4 pass in all\n") } })));
  assert.ok(other.failures.includes(`the agentguard anchor's rules differ from ${PF_BASE}: 1 missing, 1 extra`), other.failures.join("\n"));
  assert.ok(other.log.includes("firewall: missing from the anchor: block drop in log all"));
  const lockdown = checkFirewall(ctxOf(pfFiles(), pfRun({ loaded: { stdout: "block drop out log all\npass out quick on utun0 all\n" } })));
  assert.ok(lockdown.failures.includes("the agentguard anchor holds the lockdown rules"));
  const timedOut = checkFirewall(ctxOf(pfFiles(), pfRun({ info: { status: null, error: "ran out of time" } })));
  assert.ok(timedOut.failures.includes("pfctl -s info ran out of time"), "a command that runs out of time fails its check");
  const changed = PF_CONF_TEXT.replace('anchor "agentguard"\n', "");
  const r = checkFirewall(ctxOf(pfFiles(changed), pfRun({ made: { stdout: `${changed}anchor "agentguard"\n` } })));
  assert.ok(r.failures.includes(`${PF_CONF} changed since the accepted baseline (${sha(PF_CONF_TEXT).slice(0, 12)} to ${sha(changed).slice(0, 12)})`), r.failures.join("\n"));
  assert.ok(r.failures.includes(`${PF_CONF} differs from what ${PF_MAIN_SH} makes of it, so the next start-up may not load the agentguard anchor`));
  const none = checkFirewall(ctxOf(pfFiles(PF_CONF_TEXT, null), pfRun()));
  assert.ok(none.failures.includes(`no accepted baseline: run sudo ${NODE} ${SCRIPT} --accept pf-conf`), none.failures.join("\n"));
});

// --- 4. Sealed checks -----------------------------------------------------------------------------

test("check 4: each environment's sealed check passes; a failure names the folder and the count, and the FAIL lines stay in the log", () => {
  const f = fakeFs({ "/opt/acme-environment/sealed-check.conf": { file: "folder /x", mode: 0o600 }, "/opt/demo-environment/x": { file: "" }, "/opt/other/sealed-check.conf": { file: "" } });
  const pass = fakeRun([[/sealed-check\.mjs \/opt\/acme-environment\/sealed-check\.conf$/, { stdout: "PASS folder /srv/acme\nPASS outsider person-a\nPASS: 2 checks\n" }]]);
  const r = checkSealed(ctxOf(f, pass));
  assert.deepEqual(r.failures, []);
  assert.equal(r.covered, 2);
  assert.equal(pass.calls.length, 1, "only an environment with a check file, and only /opt/*-environment");
  assert.equal(pass.calls[0].line, `${NODE} /opt/recursica-kit/current/circlechat/cluster/sealed-check.mjs /opt/acme-environment/sealed-check.conf`);
  assert.ok(r.log.includes("sealed: /opt/demo-environment has no sealed-check.conf"));
  const fail = fakeRun([[/sealed-check\.mjs/, { status: 1, stdout: "PASS folder /srv/acme\nFAIL outsider person-a: can open /srv/acme\nFAIL: 1 of 2 checks failed\n" }]]);
  const bad = checkSealed(ctxOf(f, fail));
  assert.deepEqual(bad.failures, ["/opt/acme-environment: 1 of 2 sealed checks failed"]);
  assert.ok(bad.log.includes("sealed: /opt/acme-environment: FAIL outsider person-a: can open /srv/acme"));
  const refused = checkSealed(ctxOf(f, fakeRun([[/sealed-check\.mjs/, { status: 2, stdout: "FAIL: /opt/acme-environment/sealed-check.conf line 1: write \"folder <path>\"\n" }]])));
  assert.deepEqual(refused.failures, ["/opt/acme-environment: the sealed check refused its check file (exit 2)"]);
});

test("a check that covered nothing fails, and a check that throws fails without stopping the others", async () => {
  const f = fakeFs({ "/opt/other/x": { file: "" } });
  const [sealed, thrown, fine] = await runChecks(ctxOf(f, fakeRun()), [checkSealed, () => { throw new Error("boom"); }, () => ({ name: "fine", covered: 1, failures: [], log: [] })]);
  assert.deepEqual(sealed.failures, ["covered nothing"]);
  assert.deepEqual(thrown.failures, ["the check stopped: boom"]);
  assert.deepEqual(fine.failures, []);
});

// --- 5. Tailscale serve ---------------------------------------------------------------------------

const SERVE = {
  TCP: { 4000: { TCPForward: "127.0.0.1:4001" }, 443: { HTTPS: true } },
  Web: { "node-a.example.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:8080" } } } },
  Services: {
    "svc:demo": { TCP: { 443: { HTTPS: true } }, Web: { "demo.example.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:5400/demo/" } } } } },
  },
};
const EXPECTED = [{ name: "tcp:443", to: "http://127.0.0.1:8080" }, { name: "tcp:4000", to: "127.0.0.1:4001" }, { name: "svc:demo", to: "http://127.0.0.1:5400/demo/" }];

test("serveEntries: one entry for each top-level port and each Service, with its target, and no host name", () => {
  const { entries, funnel } = serveEntries(SERVE);
  assert.deepEqual(entries, [{ name: "tcp:443", to: "http://127.0.0.1:8080" }, { name: "tcp:4000", to: "127.0.0.1:4001" }, { name: "svc:demo", to: "http://127.0.0.1:5400/demo/" }]);
  assert.deepEqual(funnel, []);
  assert.doesNotMatch(JSON.stringify(entries), /ts\.net/);
  // Several handlers, a Service on two ports, and an empty status.
  const two = serveEntries({ Services: { "svc:app": { TCP: { 443: { HTTPS: true }, 8443: { TCPForward: "127.0.0.1:9000" } },
    Web: { "app.example.ts.net:443": { Handlers: { "/api": { Proxy: "http://127.0.0.1:3000" }, "/": { Path: "/srv/www" } } } } } } });
  assert.deepEqual(two.entries, [{ name: "svc:app", to: "443 / path:/srv/www, /api http://127.0.0.1:3000, 8443 127.0.0.1:9000" }]);
  assert.deepEqual(serveEntries({}), { entries: [], funnel: [] });
});

test("compareServe: an extra entry, a missing entry and another target each fail; Funnel fails", () => {
  const { entries } = serveEntries(SERVE);
  assert.deepEqual(compareServe(EXPECTED, entries), []);
  assert.deepEqual(compareServe(EXPECTED.filter((e) => e.name !== "svc:demo"), entries), ["svc:demo is served, to http://127.0.0.1:5400/demo/, and neither security.serve nor any environment's file lists it"]);
  assert.deepEqual(compareServe([...EXPECTED, { name: "svc:docs", to: "http://127.0.0.1:7000" }], entries), ["svc:docs is in security.serve, and tailscale serve doesn't serve it"]);
  assert.deepEqual(compareServe(EXPECTED.map((e) => (e.name === "tcp:4000" ? { ...e, to: "127.0.0.1:4002" } : e)), entries), ["tcp:4000 serves to 127.0.0.1:4001, and security.serve says 127.0.0.1:4002"]);
  const funnel = serveEntries({ ...SERVE, AllowFunnel: { "node-a.example.ts.net:443": true }, Services: { "svc:demo": { ...SERVE.Services["svc:demo"], AllowFunnel: { "demo.example.ts.net:443": true } } } });
  assert.deepEqual(funnel.funnel, ["the computer's own serve", "svc:demo"]);
});

const siteWith = (security, servers = [{ id: "ollama", kind: "ollama", port: 11434 }]) => ({ value: { nodes: [{ name: "node-a", control: true, servers }], ...(security ? { security } : {}) } });

// Root's own Tailscale command, root:wheel 755, in root's tools folder.
const rootTailscale = (extra = {}) => ({ "/opt/recursica-tools/bin/tailscale": { file: "tailscale", mode: 0o755, ...extra } });

test("check 5 runs root's own tailscale serve status, never the owner's, and compares with security.serve", () => {
  const fsx = fakeFs({ ...confFile(), ...rootTailscale() });
  const run = fakeRun([[/tailscale serve status --json$/, { stdout: JSON.stringify(SERVE) }]]);
  const r = checkServe(ctxOf(fsx, run, { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(r.failures, []);
  assert.equal(r.covered, 3);
  assert.equal(run.calls.length, 1);
  const call = run.calls[0];
  assert.equal(call.line, "/opt/recursica-tools/bin/tailscale serve status --json", "root's own build, by its full path: no sudo, no owner, no PATH lookup");
  assert.equal(call.opts.cwd, undefined, "realSystem runs from / with the system's PATH");
  assert.equal(call.opts.env, undefined);
  assert.ok(call.opts.timeout > 0);
  const funnel = fakeRun([[/tailscale serve status/, { stdout: JSON.stringify({ ...SERVE, AllowFunnel: { "node-a.example.ts.net:443": true } }) }]]);
  const f = checkServe(ctxOf(fsx, funnel, { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(f.failures, ["Funnel is on for the computer's own serve"]);
  assert.ok(f.failures.every((l) => !/ts\.net/.test(l)), "no host name reaches Slack");
  const nolist = checkServe(ctxOf(fsx, funnel, { site: siteWith(null) }));
  assert.ok(nolist.failures.includes("site.json has no security.serve, so the check has no list to compare with"));
  const broken = checkServe(ctxOf(fsx, fakeRun([[/tailscale/, { status: 1, stderr: "not running" }]]), { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(broken.failures, ["tailscale serve status failed (exit 1)"]);
  const garbled = checkServe(ctxOf(fsx, fakeRun([[/tailscale/, { stdout: "not json" }]]), { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(garbled.failures, ["tailscale serve status gave no JSON"]);
});

test("check 5 runs no tailscale another account could change: missing, not root's, writable or a link", () => {
  const cases = [
    [{}, /^root's own Tailscale command can't be run: \/opt\/recursica-tools\/bin\/tailscale is missing$/],
    [rootTailscale({ uid: 501 }), /tailscale is not root's$/],
    [rootTailscale({ mode: 0o775 }), /tailscale can be changed by its group$/],
    [{ "/opt/recursica-tools/bin/tailscale": { link: "/opt/homebrew/bin/tailscale" } }, /tailscale is a link$/],
    [{ ...rootTailscale(), "/opt/recursica-tools/bin": { dir: true, uid: 501 } }, /\/opt\/recursica-tools\/bin is not root's$/],
  ];
  for (const [entries, want] of cases) {
    const run = fakeRun([[/tailscale/, { stdout: JSON.stringify(SERVE) }]]);
    const r = checkServe(ctxOf(fakeFs({ ...confFile(), ...entries }), run, { site: siteWith({ serve: EXPECTED }) }));
    assert.equal(r.failures.length, 1, JSON.stringify(r.failures));
    assert.match(r.failures[0], want);
    assert.deepEqual(run.calls, [], "nothing runs");
  }
});

test("check 5 needs no owner: it reads tailscale serve even when the cluster's settings can't be read", () => {
  const run = fakeRun([[/tailscale serve status --json$/, { stdout: JSON.stringify(SERVE) }]]);
  const r = checkServe(ctxOf(fakeFs(rootTailscale()), run, { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(r.failures, []);
  assert.ok(!run.calls.some((c) => /sudo|-u person-a/.test(c.line)));
});

// An environment's rendered file, as deploy/environment.sh writes it: root:wheel 600, with lines the
// check never reads.
const envFile = (name, lines, extra = {}) => ({
  [`/opt/${name}-environment/environment.env`]: {
    file: [`NAME=${name}`, "RC_VAULT_KEY=/opt/recursicachat-acme/etc/vault.key", ...lines, ""].join("\n"),
    mode: 0o600,
    ...extra,
  },
});
const ACME_ENV = envFile("acme", [
  "TS_CHAT_SERVICE=svc:acme-chat", "TS_CHAT_TARGET=http://127.0.0.1:20400",
  "TS_EXPLORER_SERVICE=svc:acme-explorer", "TS_EXPLORER_TARGET=http://127.0.0.1:20452",
]);
const acmeServe = (chat = "http://127.0.0.1:20400") => ({
  ...SERVE,
  Services: {
    ...SERVE.Services,
    "svc:acme-chat": { TCP: { 443: { HTTPS: true } }, Web: { "acme-chat.example.ts.net:443": { Handlers: { "/": { Proxy: chat } } } } },
    "svc:acme-explorer": { TCP: { 443: { HTTPS: true } }, Web: { "acme-explorer.example.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:20452" } } } } },
  },
});

test("environmentServices: each environment's own Services from its root-owned file, and nothing else", () => {
  const fsx = fakeFs({
    ...ACME_ENV,
    ...envFile("acmetemp", ["TS_CHAT_SERVICE=svc:acme-chat-temp", "TS_CHAT_TARGET=http://127.0.0.1:20500"]),
    "/opt/cluster-environment/site.json": { file: "{}", mode: 0o640 },
    "/opt/empty-environment/stacks-commit": { file: C1 },
  });
  const r = environmentServices(fsx);
  assert.deepEqual(r.services, [
    { name: "svc:acme-chat", to: "http://127.0.0.1:20400", from: "/opt/acme-environment/environment.env" },
    { name: "svc:acme-explorer", to: "http://127.0.0.1:20452", from: "/opt/acme-environment/environment.env" },
    { name: "svc:acme-chat-temp", to: "http://127.0.0.1:20500", from: "/opt/acmetemp-environment/environment.env" },
  ]);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.log, ["serve: /opt/empty-environment has no environment.env, so it declares no Service"]);
  assert.ok(!JSON.stringify(r).includes("vault"), "only NAME and the TS_ lines are read");
  assert.deepEqual(environmentServices(fakeFs({ "/etc/x": { file: "" } })), { services: [], problems: [], log: [] });
});

test("environmentServices: a file another account could change declares nothing, and says why", () => {
  const cases = [
    [{ mode: 0o620 }, /environment\.env can be changed by its group/],
    [{ uid: 501 }, /environment\.env is not root's/],
  ];
  for (const [extra, want] of cases) {
    const r = environmentServices(fakeFs(envFile("acme", ["TS_CHAT_SERVICE=svc:acme-chat", "TS_CHAT_TARGET=http://127.0.0.1:20400"], extra)));
    assert.deepEqual(r.services, []);
    assert.equal(r.problems.length, 1);
    assert.match(r.problems[0], /^\/opt\/acme-environment\/environment\.env declares no Service: another account could change it/);
    assert.match(r.problems[0], want);
  }
  const folder = environmentServices(fakeFs({ ...ACME_ENV, "/opt/acme-environment": { dir: true, mode: 0o777 } }));
  assert.match(folder.problems[0], /\/opt\/acme-environment can be changed by any account/);
  const link = environmentServices(fakeFs({ "/opt/acme-environment/environment.env": { link: "/tmp/env" } }));
  assert.match(link.problems[0], /environment\.env is a link/);
});

test("environmentServices: a file may declare only its own Services, each to a local port", () => {
  const r = environmentServices(fakeFs({
    ...envFile("acme", ["TS_CHAT_SERVICE=svc:recursica-chat", "TS_CHAT_TARGET=http://127.0.0.1:20400", "TS_GIT_SERVICE=svc:acme-git", "TS_GIT_TARGET=http://0.0.0.0:20410"]),
    ...envFile("other", ["TS_CHAT_SERVICE=svc:other-chat", "TS_CHAT_TARGET=http://127.0.0.1:20600"], {}),
  }));
  assert.deepEqual(r.problems, [
    "/opt/acme-environment/environment.env: TS_CHAT_SERVICE isn't svc:acme-chat, the environment's own, so it isn't accepted",
    "/opt/acme-environment/environment.env: svc:acme-git has no target of the form http://127.0.0.1:<port>, so it isn't accepted",
  ]);
  assert.deepEqual(r.services.map((e) => e.name), ["svc:other-chat"]);
  const renamed = environmentServices(fakeFs({ "/opt/acme-environment/environment.env": { file: "NAME=other\nTS_CHAT_SERVICE=svc:other-chat\nTS_CHAT_TARGET=http://127.0.0.1:20600\n", mode: 0o600 } }));
  assert.deepEqual(renamed.problems, ["/opt/acme-environment/environment.env names another environment, so it declares no Service"]);
});

test("allowedServe: a Service in security.serve and an environment's file must name one target", () => {
  const env = [{ name: "svc:demo", to: "http://127.0.0.1:9999", from: "/opt/demo-environment/environment.env" }];
  assert.deepEqual(allowedServe(EXPECTED, env).problems, ["svc:demo: /opt/demo-environment/environment.env says http://127.0.0.1:9999, and security.serve says http://127.0.0.1:5400/demo/"]);
  assert.deepEqual(allowedServe(EXPECTED, [{ ...env[0], to: "http://127.0.0.1:5400/demo/" }]), { allowed: EXPECTED, problems: [] });
});

test("check 5 accepts an environment's own Services on the ports its file names, and only those", () => {
  const fsx = fakeFs({ ...confFile(), ...rootTailscale(), ...ACME_ENV });
  const ok = checkServe(ctxOf(fsx, fakeRun([[/tailscale serve status --json$/, { stdout: JSON.stringify(acmeServe()) }]]), { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(ok.failures, []);
  assert.ok(ok.log.includes("serve: svc:acme-chat to http://127.0.0.1:20400 is /opt/acme-environment's"));
  // Another port than the file names fails.
  const moved = checkServe(ctxOf(fsx, fakeRun([[/tailscale/, { stdout: JSON.stringify(acmeServe("http://127.0.0.1:20401")) }]]), { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(moved.failures, ["svc:acme-chat serves to http://127.0.0.1:20401, and /opt/acme-environment/environment.env says http://127.0.0.1:20400"]);
  // With no environment's file, the same Services fail, as before.
  const none = checkServe(ctxOf(fakeFs({ ...confFile(), ...rootTailscale() }), fakeRun([[/tailscale/, { stdout: JSON.stringify(acmeServe()) }]]), { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(none.failures, [
    "svc:acme-chat is served, to http://127.0.0.1:20400, and neither security.serve nor any environment's file lists it",
    "svc:acme-explorer is served, to http://127.0.0.1:20452, and neither security.serve nor any environment's file lists it",
  ]);
  // An environment's Service that isn't served yet is logged, not failed.
  const down = checkServe(ctxOf(fsx, fakeRun([[/tailscale/, { stdout: JSON.stringify(SERVE) }]]), { site: siteWith({ serve: EXPECTED }) }));
  assert.deepEqual(down.failures, []);
  assert.ok(down.log.includes("serve: svc:acme-chat to http://127.0.0.1:20400 is /opt/acme-environment's, not served now"));
  // A file another account could change accepts nothing, and says so.
  const loose = checkServe(ctxOf(fakeFs({ ...confFile(), ...rootTailscale(), ...envFile("acme", ["TS_CHAT_SERVICE=svc:acme-chat", "TS_CHAT_TARGET=http://127.0.0.1:20400"], { mode: 0o666 }) }), fakeRun([[/tailscale/, { stdout: JSON.stringify(acmeServe()) }]]), { site: siteWith({ serve: EXPECTED }) }));
  assert.equal(loose.failures.length, 3);
  assert.match(loose.failures[0], /environment\.env declares no Service: another account could change it/);
});

test("the site check takes security.serve as svc:<name> or tcp:<port> entries with a target", () => {
  assert.deepEqual(serveListErrors(EXPECTED), []);
  assert.equal(serveListErrors([{ name: "svc:Demo", to: "x" }]).length, 1);
  assert.equal(serveListErrors([{ name: "tcp:443", to: "" }]).length, 1);
});

// --- 6. Ollama and RustDesk -----------------------------------------------------------------------

const ollamaAnswer = (body) => async (url, opts) => {
  assert.equal(url, "http://127.0.0.1:11434/api/status");
  assert.ok(opts.signal, "the request has a time limit");
  return { json: async () => body };
};
const OWNER_TOML = `${HOME}/${RUSTDESK_TOML}`;

test("check 6 passes: cloud off, direct IP access off in both settings files, nothing on 21118-21120", async () => {
  const f = fakeFs({ ...confFile(), [ROOT_RUSTDESK]: { file: "[options]\ndirect-server = 'N'\n" } });
  const run = fakeRun([
    [new RegExp(`/usr/bin/sudo -u person-a -H /usr/bin/env -i HOME=${HOME} PATH=\\S+ /bin/cat ${OWNER_TOML}$`), { stdout: "[options]\nverification-method = 'use-permanent-password'\n" }],
    [/^\/usr\/sbin\/lsof -nP -iTCP:21118-21120 -sTCP:LISTEN$/, { status: 1 }],
  ]);
  const r = await checkOllamaRustdesk(ctxOf(f, run, { site: siteWith(null), sys: { fetch: ollamaAnswer({ cloud: { disabled: true, source: "env" } }) } }));
  assert.deepEqual(r.failures, []);
  assert.equal(r.covered, 1 + 2 + 3);
});

test("check 6 fails: cloud on, direct-server Y in either file, and a listener names its port and command", async () => {
  const f = fakeFs({ ...confFile(), [ROOT_RUSTDESK]: { file: '[options]\ndirect-server = "Y"\n' } });
  const run = fakeRun([
    [/\/bin\/cat /, { stdout: "[options]\ndirect-server = 'Y'\n" }],
    [/lsof/, { stdout: "COMMAND   PID USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME\nrustdesk  412 root   10u  IPv4 0x1234567890abcdef      0t0  TCP *:21118 (LISTEN)\nrustdesk  412 root   11u  IPv6 0x1234567890abcdee      0t0  TCP *:21118 (LISTEN)\n" }],
  ]);
  const r = await checkOllamaRustdesk(ctxOf(f, run, { site: siteWith(null), sys: { fetch: ollamaAnswer({ cloud: { disabled: false } }) } }));
  assert.deepEqual(r.failures, [
    "Ollama on port 11434 has cloud on",
    `the owner's ~/${RUSTDESK_TOML} turns direct IP access on`,
    `${ROOT_RUSTDESK} turns direct IP access on`,
    "port 21118 has a listener: rustdesk",
  ]);
  assert.equal(await ollamaCloud(ollamaAnswer({ version: "0.40.15" }), 11434), "unknown");
  assert.equal(await ollamaCloud(async () => { throw new Error("refused"); }, 11434), "no answer");
  assert.deepEqual(listeners(""), []);
});

test("check 6: a missing settings file is a log line, not a failure", async () => {
  const run = fakeRun([[/\/bin\/cat /, { status: 1, stderr: `cat: ${OWNER_TOML}: No such file or directory` }], [/lsof/, { status: 1 }]]);
  const r = await checkOllamaRustdesk(ctxOf(fakeFs(confFile()), run, { site: siteWith(null, []) }));
  assert.deepEqual(r.failures, []);
  assert.equal(r.covered, 3, "the three ports");
  assert.ok(r.log.includes(`rustdesk: no ${ROOT_RUSTDESK}`));
  assert.ok(r.log.some((l) => l.startsWith("rustdesk: the owner has no")));
  assert.ok(r.log.includes("ollama: site.json names no Ollama server on the control computer"));
});

// --- 7. The owner's home, and sudoers -------------------------------------------------------------

const SUDOERS_FILES = { "/etc/sudoers": { file: "root ALL=(ALL) ALL\n", mode: 0o440 }, "/etc/sudoers.d/admin-b": { file: "admin-b ALL=(ALL) ALL\n", mode: 0o440 } };
const sudoersBaseline = (files = SUDOERS_FILES) => ({ sudoers: Object.fromEntries(Object.entries(files).map(([f, e]) => [f, sha(e.file)])) });
// What sudo -V prints to root, in part: the secure_path line install-cluster.sh's file sets.
const SUDO_V = (secure = "/usr/bin:/bin:/usr/sbin:/sbin") => `Sudo version 1.9.13p2\nSudoers policy plugin version 1.9.13p2\n${secure === null ? "" : `Value to override user's $PATH with: ${secure}\n`}Path to authentication methods: none\n`;
const homeRun = (rootOwned, secure) => fakeRun([
  [/^\/usr\/bin\/sudo -V$/, { stdout: SUDO_V(secure) }],
  [/find -x \/Users\/person-a -maxdepth 4 -user 0 -print0$/, { stdout: rootOwned.map((p) => `${p}\0`).join(""), status: 1, stderr: `find: ${HOME}/Library/Mail: Operation not permitted\n` }],
  [/find -x \/Users\/person-a -maxdepth 4 -print0$/, { stdout: [HOME, `${HOME}/a`, `${HOME}/acme-client`, `${HOME}/acme-client/notes`].map((p) => `${p}\0`).join(""), status: 1, stderr: `find: ${HOME}/Library/Mail: Operation not permitted\n` }],
]);
// The system's folders in sudo's secure_path, root's with no group or other write.
const SYSTEM_DIRS = Object.fromEntries(["/usr/bin", "/bin", "/usr/sbin", "/sbin"].map((d) => [d, { dir: true }]));
const homeFs = (baseline = sudoersBaseline(), files = SUDOERS_FILES) => fakeFs({ ...confFile(), ...SYSTEM_DIRS, ...files, ...(baseline ? { [BASELINE]: { file: JSON.stringify(baseline), mode: 0o600 } } : {}) });

test("check 7 passes: nothing in the owner's home is root's, a folder macOS keeps from root is only logged, sudoers matches", () => {
  const r = checkHome(ctxOf(homeFs(), homeRun([])));
  assert.deepEqual(r.failures, []);
  assert.equal(r.covered, 4 + 2 + 4, "home entries, sudoers files and secure_path's folders");
  assert.ok(r.log.includes("home: macOS kept 1 folder from root"));
  assert.ok(r.log.includes(`home: kept from root: ${HOME}/Library/Mail`));
});

test("check 7 fails with the count of root's files only: no path from the owner's home reaches Slack", () => {
  const r = checkHome(ctxOf(homeFs(), homeRun([`${HOME}/acme-client`, `${HOME}/acme-client/notes`])));
  assert.deepEqual(r.failures, ["2 files in the owner's home are root's; the list is in root's log"]);
  assert.ok(r.log.includes(`home: root's: ${HOME}/acme-client`), "the paths go to root's log");
  const text = slackText("node-a", [r]);
  assert.doesNotMatch(text, /acme-client|\/Users\//);
  assert.match(text, /^• Owner's home and sudoers: 2 files in the owner's home are root's; the list is in root's log$/m);
  const one = checkHome(ctxOf(homeFs(), homeRun([`${HOME}/acme-client`])));
  assert.deepEqual(one.failures, ["1 file in the owner's home is root's; the list is in root's log"]);
  const broken = checkHome(ctxOf(homeFs(), fakeRun([[/find/, { status: 1, stderr: "find: -x: unknown primary\n" }]])));
  assert.ok(broken.failures.some((l) => l.startsWith("find failed looking through the owner's home (exit 1)")));
});

test("check 7: sudoers files changed, added or removed against the baseline each fail, by name; no baseline says how to accept", () => {
  const changed = { ...SUDOERS_FILES, "/etc/sudoers.d/admin-b": { file: "admin-b ALL=(ALL) NOPASSWD: ALL\n", mode: 0o440 } };
  assert.deepEqual(checkHome(ctxOf(homeFs(sudoersBaseline(), changed), homeRun([]))).failures, ["/etc/sudoers.d/admin-b changed since the accepted baseline"]);
  const added = { ...SUDOERS_FILES, "/etc/sudoers.d/person-c": { file: "person-c ALL=(ALL) ALL\n", mode: 0o440 } };
  assert.deepEqual(checkHome(ctxOf(homeFs(sudoersBaseline(), added), homeRun([]))).failures, ["/etc/sudoers.d/person-c was added since the accepted baseline"]);
  const removed = { "/etc/sudoers": SUDOERS_FILES["/etc/sudoers"], "/etc/sudoers.d/.keep": { dir: true } };
  assert.ok(checkHome(ctxOf(homeFs(sudoersBaseline(), removed), homeRun([]))).failures.includes("/etc/sudoers.d/admin-b was removed since the accepted baseline"));
  assert.deepEqual(checkHome(ctxOf(homeFs(null), homeRun([]))).failures, [`no accepted baseline: run sudo ${NODE} ${SCRIPT} --accept sudoers`]);
  const loose = fakeFs({ ...confFile(), ...SYSTEM_DIRS, ...SUDOERS_FILES, [BASELINE]: { file: JSON.stringify(sudoersBaseline()), mode: 0o644 } });
  assert.deepEqual(checkHome(ctxOf(loose, homeRun([]))).failures, [`${BASELINE} is not a plain file only root can read and change`]);
  assert.deepEqual(hashChanges({ a: "1", b: "2" }, { a: "1", c: "3" }), { changed: [], added: ["c"], removed: ["b"] });
});

test("check 7: sudo must set a secure_path, and each folder in it, and above it, is root's with no group or other write", () => {
  assert.equal(securePath(SUDO_V()), "/usr/bin:/bin:/usr/sbin:/sbin");
  assert.equal(securePath(SUDO_V(null)), null);
  assert.equal(securePath("Value to override user's $PATH with: \n"), null);
  // No secure_path: sudo finds a bare program on the caller's PATH.
  assert.deepEqual(checkHome(ctxOf(homeFs(), homeRun([], null))).failures, ["sudo sets no secure_path: a program named by its bare name after sudo is found on the PATH of the account that ran sudo"]);
  // /usr/local/bin is the owner's: it fails by name. A relative folder fails too.
  const owned = fakeFs({ ...confFile(), ...SYSTEM_DIRS, ...SUDOERS_FILES, [BASELINE]: { file: JSON.stringify(sudoersBaseline()), mode: 0o600 }, "/usr/local/bin": { dir: true, uid: 501 } });
  assert.deepEqual(checkHome(ctxOf(owned, homeRun([], "/usr/bin:/bin:/usr/local/bin"))).failures, ["sudo's secure_path: /usr/local/bin is not root's"]);
  const loose = fakeFs({ ...confFile(), ...SYSTEM_DIRS, ...SUDOERS_FILES, [BASELINE]: { file: JSON.stringify(sudoersBaseline()), mode: 0o600 }, "/opt/tools/bin": { dir: true, mode: 0o775 } });
  assert.deepEqual(checkHome(ctxOf(loose, homeRun([], "/usr/bin:/opt/tools/bin:bin"))).failures, ["sudo's secure_path: /opt/tools/bin can be changed by its group", "sudo's secure_path holds a folder that is not a full path"]);
  // sudo -V that fails says so, and the rest of the check still runs.
  const broken = fakeRun([[/find/, { stdout: "" }], [/sudo -V/, { status: 1 }]]);
  assert.ok(checkHome(ctxOf(homeFs(), broken)).failures.includes("sudo -V exit 1, so sudo's secure_path can't be read"));
});

// --- 8. Root's copies -----------------------------------------------------------------------------

const copiesFs = (over = {}) => fakeFs({
  [`/opt/recursica-kit/${C1}/circlechat/README.md`]: { file: "kit" },
  "/opt/recursica-kit/current": { link: C1 },
  [`/opt/recursica-harness-deploy/${C2}/package.json`]: { file: "{}" },
  "/opt/recursica-harness-deploy/current": { link: `/opt/recursica-harness-deploy/${C2}` },
  [`/opt/recursica-kev/${C3}/src/README.md`]: { file: "kev" },
  "/opt/recursica-ollama/0.40.16/bin/ollama": { file: "ollama", mode: 0o755 },
  "/opt/node/v24.0.0/bin/node": { file: "node", mode: 0o755 },
  ...over,
});
const gitRun = (over = {}) => fakeRun([
  [new RegExp(`^/usr/bin/sudo -u _recursicabuild -H /usr/bin/git -C /opt/recursica-build/mirrors/recursica-harness\\.git merge-base --is-ancestor ${C2} main$`), over.harness ?? { status: 0 }],
  [new RegExp(`^/usr/bin/git -C /opt/recursica-kev/${C3}/src rev-parse --verify --quiet origin/main\\^\\{commit\\}$`), over.kevMain ?? { status: 0, stdout: `${C3}\n` }],
  [new RegExp(`^/usr/bin/git -C /opt/recursica-kev/${C3}/src merge-base --is-ancestor ${C3} origin/main$`), over.kev ?? { status: 0 }],
]);

test("check 8 passes: every copy is root's with no group or other write, and each commit is on main", async () => {
  const asked = [];
  const run = gitRun();
  const r = await checkRootCopies(ctxOf(copiesFs(), run, { sys: { verify: async (c, repo) => { asked.push([c, repo]); return { ok: true }; } } }));
  assert.deepEqual(r.failures, []);
  assert.deepEqual(asked, [[C1, "acme/kit"]]);
  assert.ok(run.calls.every((c) => c.opts.cwd === "/" && c.opts.timeout > 0));
  assert.ok(!run.calls.some((c) => /fetch|pull/.test(c.line)), "the check fetches nothing");
  // The entries examined, then one commit each for the kit, the harness and Kev.
  const entries = 4 + 3 + 3 + 3 + 3;
  assert.equal(r.covered, entries + 3);
});

test("check 8 fails: a file another account owns or can write, a commit off main, a clone with no origin/main, an unverified kit", async () => {
  const fsx = copiesFs({
    [`/opt/recursica-kit/${C1}/circlechat/x`]: { file: "x", uid: 501 },
    "/opt/node/v24.0.0/bin/npm": { file: "npm", mode: 0o666 },
  });
  const run = gitRun({ harness: { status: 1 }, kevMain: { status: 1 } });
  const r = await checkRootCopies(ctxOf(fsx, run, { sys: { verify: async () => ({ ok: false, reason: "main on GitHub doesn't hold the commit" }) } }));
  assert.deepEqual(r.failures, [
    `/opt/recursica-kit/${C1}/circlechat/x is not root's`,
    `kit ${C1.slice(0, 7)}: main on GitHub doesn't hold the commit`,
    `harness ${C2.slice(0, 7)} is not on main in /opt/recursica-build/mirrors/recursica-harness.git`,
    `/opt/recursica-kev/${C3}/src has no origin/main`,
    "/opt/node/v24.0.0/bin/npm can be changed by any account",
  ]);
  // A copy that's a link, or missing: the kit and Node must be there; the others may be absent.
  const linked = await checkRootCopies(ctxOf(fakeFs({ "/opt/recursica-kit": { link: "/Users/person-a/kit" }, "/opt/node/v24.0.0/bin/node": { file: "node" } }), fakeRun()));
  assert.deepEqual(linked.failures, ["/opt/recursica-kit is a link"]);
  assert.ok(linked.log.includes("copies: no /opt/recursica-kev on this computer"));
  const missing = await checkRootCopies(ctxOf(fakeFs({ "/opt/x": { file: "" } }), fakeRun()));
  assert.deepEqual(missing.failures, ["/opt/recursica-kit is missing", "/opt/node is missing"]);
});

// --- The run --------------------------------------------------------------------------------------

const results = (bad = {}) => ["Root's PATH and jobs", "Root's tools", "Firewall", "Sealed checks", "Tailscale serve", "Ollama and RustDesk", "Owner's home and sudoers", "Root's copies"]
  .map((name) => ({ name, covered: 10, failures: bad[name] ?? [], log: [] }));

test("the Slack post: one head line, then one line for each failure, capped for each check", () => {
  assert.equal(slackText("node-a", results()), ":white_check_mark: Security check on node-a: 8 of 8 checks pass (80 items).");
  assert.equal(statusDetail(results()), "8 of 8 checks pass, 80 items");
  const bad = results({ Firewall: ["pf is not enabled"], "Tailscale serve": ["Funnel is on for svc:demo"] });
  assert.equal(slackText("node-a", bad), [
    ":x: Security check on node-a: 2 of 8 checks failed (80 items).",
    "• Firewall: pf is not enabled",
    "• Tailscale serve: Funnel is on for svc:demo",
  ].join("\n"));
  assert.equal(statusDetail(bad), "2 of 8 checks failed: Firewall, Tailscale serve");
  const many = slackText("node-a", results({ Firewall: Array.from({ length: 12 }, (_, i) => `line ${i}`) })).split("\n");
  assert.equal(many.length, 1 + 8 + 1);
  assert.equal(many.at(-1), "• Firewall: and 4 more; the list is in root's log");
});

test("the nightly run posts once, records the status, prints the log lines, never writes the baseline, and a failed post keeps the exit code", async () => {
  const fsx = fakeFs({ ...confFile(), "/opt/x": { file: "" } });
  const posts = [], statuses = [], printed = [];
  const code = await nightly({
    sys: system(fsx, fakeRun()), env: {}, out: (l) => printed.push(l),
    post: async (text) => { posts.push(text); return { ok: false, error: "channel_not_found" }; },
    status: (ok, detail) => statuses.push([ok, detail]),
  });
  assert.equal(code, 1);
  assert.equal(posts.length, 1);
  assert.match(posts[0], /^:x: Security check on node-a: \d of 8 checks failed \(\d+ items\)\.$/m);
  assert.match(posts[0], /^• Sealed checks: covered nothing$/m);
  assert.match(posts[0], new RegExp(`^• Owner's home and sudoers: no accepted baseline: run sudo ${NODE.replace(/\./g, "\\.")} \\S+ --accept sudoers$`, "m"));
  assert.equal(statuses.length, 1);
  assert.equal(statuses[0][0], false);
  assert.match(statuses[0][1], /^\d of 8 checks failed: /);
  assert.ok(printed.some((l) => /slack: the security check's post failed \(channel_not_found\)/.test(l)));
  assert.ok(printed.some((l) => /^FAIL Sealed checks: 0 items/m.test(l)));
  assert.deepEqual(fsx.writes, [], "the nightly run writes no file");
});

test("main: root only; --accept takes sudoers or pf-conf, from a person who ran sudo", async () => {
  const out = [];
  const o = (l) => out.push(l);
  assert.equal(await main([], { getuid: () => 501, out: o, sys: system(fakeFs()) }), 2);
  assert.equal(await main(["--accept", "sudoers"], { getuid: () => 0, env: {}, out: o, sys: system(fakeFs()) }), 2);
  assert.equal(await main(["--accept", "sudoers"], { getuid: () => 0, env: { SUDO_USER: "root" }, out: o, sys: system(fakeFs()) }), 2);
  assert.equal(await main(["--accept", "pf"], { getuid: () => 0, env: { SUDO_USER: "admin-b" }, out: o, sys: system(fakeFs()) }), 2);
  assert.equal(await main(["--other"], { getuid: () => 0, env: {}, out: o, sys: system(fakeFs()) }), 2);
  assert.deepEqual(ACCEPT, ["sudoers", "pf-conf"]);
});

// --accept writes into a real folder of the test's own account, which stands in for root.
function acceptSetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "security-baseline-"));
  fs.chmodSync(dir, 0o700);
  const file = path.join(dir, "security-baseline.json");
  const fake = fakeFs({ ...SUDOERS_FILES, [PF_CONF]: { file: PF_CONF_TEXT } });
  const renames = [];
  // Reads of the system's files come from memory; the baseline's folder is real.
  const inDir = (p) => String(p).startsWith(dir);
  const fsx = {
    ...fs,
    lstatSync: (p) => (inDir(p) ? fs.lstatSync(p) : fake.lstatSync(p)),
    readdirSync: (p) => (inDir(p) ? fs.readdirSync(p) : fake.readdirSync(p)),
    readFileSync: (p, e) => (inDir(p) ? fs.readFileSync(p, e) : fake.readFileSync(p, e)),
    renameSync: (a, b) => { renames.push([a, b]); return fs.renameSync(a, b); },
  };
  const owner = { uid: process.getuid(), gid: process.getgid() };
  return { dir, file, fsx, owner, renames, sys: system(fsx) };
}

test("--accept shows what changed by name and hash prefix, then writes the baseline atomically, mode 600", { skip: process.getuid?.() === 0 && "never as root" }, () => {
  const s = acceptSetup();
  const out = [];
  assert.equal(accept({ which: "sudoers", sys: s.sys, by: "admin-b", out: (l) => out.push(l), file: s.file, owner: s.owner, now: () => new Date("2026-12-01T10:00:00Z") }), 0);
  const saved = JSON.parse(fs.readFileSync(s.file, "utf8"));
  assert.deepEqual(saved.sudoers, sudoersBaseline().sudoers);
  assert.deepEqual(saved.accepted.sudoers, { at: "2026-12-01T10:00:00.000Z", by: "admin-b" });
  assert.equal(fs.statSync(s.file).mode & 0o777, 0o600);
  assert.equal(s.renames.length, 1);
  assert.equal(path.dirname(s.renames[0][0]), s.dir, "the new file is written beside the baseline, then renamed");
  assert.deepEqual(fs.readdirSync(s.dir), ["security-baseline.json"], "no file is left over");
  assert.ok(out.includes(`sudoers: /etc/sudoers is new: ${sha(SUDOERS_FILES["/etc/sudoers"].file).slice(0, 12)}`), out.join("\n"));
  assert.ok(!out.join("\n").includes("ALL=(ALL)"), "never a file's contents");
  // pf.conf joins the same file, and the sudoers part stays.
  assert.equal(accept({ which: "pf-conf", sys: s.sys, by: "admin-b", out: () => {}, file: s.file, owner: s.owner }), 0);
  const both = JSON.parse(fs.readFileSync(s.file, "utf8"));
  assert.deepEqual(both.sudoers, saved.sudoers);
  assert.deepEqual(both["pf-conf"], { [PF_CONF]: sha(PF_CONF_TEXT) });
  // A second run with no change says so.
  const again = [];
  accept({ which: "pf-conf", sys: s.sys, by: "admin-b", out: (l) => again.push(l), file: s.file, owner: s.owner });
  assert.ok(again.includes("pf-conf: no change against the accepted baseline."));
  fs.rmSync(s.dir, { recursive: true });
});

test("--accept refuses a baseline that is a link, or a folder or file of another owner", { skip: process.getuid?.() === 0 && "never as root" }, () => {
  const s = acceptSetup();
  const target = path.join(s.dir, "elsewhere.json");
  fs.writeFileSync(target, "{}", { mode: 0o600 });
  fs.symlinkSync(target, s.file);
  const out = [];
  assert.equal(accept({ which: "sudoers", sys: s.sys, by: "admin-b", out: (l) => out.push(l), file: s.file, owner: s.owner }), 1);
  assert.match(out.join("\n"), /Nothing was accepted/);
  assert.equal(fs.readFileSync(target, "utf8"), "{}", "nothing is written through the link");
  fs.rmSync(s.file);
  const other = { uid: s.owner.uid + 1, gid: s.owner.gid };
  assert.throws(() => writeBaseline({}, { file: s.file, fsx: s.fsx, owner: other }), /is not a folder that only root can change/);
  fs.chmodSync(s.dir, 0o777);
  assert.throws(() => writeBaseline({}, { file: s.file, fsx: s.fsx, owner: s.owner }), /is not a folder that only root can change/);
  fs.chmodSync(s.dir, 0o700);
  assert.equal(fs.existsSync(s.file), false);
  fs.rmSync(s.dir, { recursive: true });
});
