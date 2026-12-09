// Tests for names-list-install.sh, in its test mode: NAMES_LIST_ROOT moves every path into a folder
// of the test's, and nothing runs as root. Every name here is made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, "names-list-install.sh");
const LIST = {
  people: { A: ["Jordan Quillfeather", "Jordan"] },
  clients: {
    acme: ["Acme Widgets", "Acme Widgets Holdings Group Limited"],
    globex: ["Globex Holdings"],
  },
  client_people: { acme_A: ["Morgan Fictitious"], globex_A: ["Riley Madeup"] },
  vendors: { vendor_A: ["Placeholder Partners"] },
  participants: { 1: ["Casey Imaginary"] },
};
const SPELLINGS = Object.values(LIST).flatMap((g) => Object.values(g).flat());

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "names-install-"));
  fs.mkdirSync(path.join(root, "etc"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "etc/agent-cluster.conf"),
    "COMPUTER=example\nOWNER=person-a\n",
  );
  const run = (args = [], input = JSON.stringify(LIST)) =>
    spawnSync("bash", [SCRIPT, ...args], {
      input,
      encoding: "utf8",
      env: {
        ...process.env,
        NAMES_LIST_ROOT: root,
        KIT_ROOT_NODE: process.execPath,
      },
    });
  return {
    root,
    run,
    file: path.join(root, "opt/recursica-private/local-redactions.json"),
    envDir: path.join(root, "etc/recursica-harness/environments"),
  };
}
const mode = (f) => fs.statSync(f).mode & 0o777;
const printsNoSpelling = (out) => {
  for (const s of SPELLINGS)
    assert.ok(
      !out.toLowerCase().includes(s.toLowerCase()),
      "a spelling was printed",
    );
};

test("writes the Studio's file, mode 440, in a folder no one else can write", () => {
  const { run, file } = setup();
  const r = run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), LIST);
  assert.equal(mode(file), 0o440);
  assert.equal(mode(path.dirname(file)), 0o755);
  assert.match(r.stdout, /names list: 9 spellings .*fingerprint [0-9a-f]{16}/);
  printsNoSpelling(r.stdout + r.stderr);
});

test("prints the step that links a new clone's list to the Studio's file, as the owner, without sudo", () => {
  const { run, file } = setup();
  const r = run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.split("\n");
  const at = lines.findIndex((l) =>
    l.startsWith(
      "For each new clone or worktree of the kit on this computer, as person-a and without sudo",
    ),
  );
  assert.ok(at > 0, r.stdout);
  assert.equal(
    lines[at + 1],
    `  /bin/ln -sfn ${file} <clone>/buzz-agents/local-redactions.json`,
  );
  printsNoSpelling(r.stdout + r.stderr);
});

test("writes each screener list with Border's people, its own client and that client's people alone", () => {
  const { run, envDir } = setup();
  fs.mkdirSync(envDir, { recursive: true });
  fs.writeFileSync(path.join(envDir, "globex-names.txt"), "an old list\n");
  const r = run(["acme"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = (e) =>
    fs
      .readFileSync(path.join(envDir, `${e}-names.txt`), "utf8")
      .trim()
      .split("\n")
      .sort();
  // Names of 1 to 3 words: the client's 5-word name is left out. No vendor and no participant.
  assert.deepEqual(lines("acme"), [
    "Acme Widgets",
    "Jordan",
    "Jordan Quillfeather",
    "Morgan Fictitious",
  ]);
  assert.deepEqual(lines("globex"), [
    "Globex Holdings",
    "Jordan",
    "Jordan Quillfeather",
    "Riley Madeup",
  ]);
  for (const e of ["acme", "globex"])
    assert.equal(mode(path.join(envDir, `${e}-names.txt`)), 0o600);
  assert.match(
    r.stdout,
    /acme screener: .*install-harness\.sh --environment acme screener/,
  );
  assert.match(r.stdout, /globex screener: /);
  printsNoSpelling(r.stdout + r.stderr);
});

test("an environment whose client isn't in the list stops the run, and nothing changes", () => {
  const { run, envDir, file } = setup();
  fs.mkdirSync(envDir, { recursive: true });
  fs.writeFileSync(path.join(envDir, "initech-names.txt"), "an old list\n");
  const r = run(["acme"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /clients has no "initech"/);
  assert.match(r.stderr, /Nothing changed/);
  assert.equal(
    fs.readFileSync(path.join(envDir, "initech-names.txt"), "utf8"),
    "an old list\n",
  );
  assert.ok(!fs.existsSync(path.join(envDir, "acme-names.txt")));
  assert.ok(!fs.existsSync(file));
  printsNoSpelling(r.stdout + r.stderr);
});

test("a second run with the same list changes nothing", () => {
  const { run } = setup();
  assert.equal(run(["acme"]).status, 0);
  const r = run(["acme"]);
  assert.equal(r.status, 0);
  assert.equal((r.stdout.match(/^unchanged: /gm) ?? []).length, 2);
});

test("works run through a link to the kit, as root runs /opt/recursica-kit/current, from /", () => {
  const { root, file, envDir } = setup();
  const links = fs.mkdtempSync(path.join(os.tmpdir(), "names-install-link-"));
  fs.symlinkSync(path.resolve(HERE, "..", ".."), path.join(links, "current"));
  const r = spawnSync(
    "bash",
    [
      path.join(links, "current", "circlechat", "kit", "names-list-install.sh"),
      "acme",
    ],
    {
      input: JSON.stringify(LIST),
      encoding: "utf8",
      cwd: "/",
      env: {
        ...process.env,
        NAMES_LIST_ROOT: root,
        KIT_ROOT_NODE: process.execPath,
      },
    },
  );
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^the list: 9 spellings/m);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), LIST);
  assert.ok(fs.existsSync(path.join(envDir, "acme-names.txt")));
  printsNoSpelling(r.stdout + r.stderr);
});

test("a check that gives no result stops the run, says so, and changes nothing", () => {
  const { root, file } = setup();
  const silent = path.join(root, "silent-node");
  fs.writeFileSync(silent, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const r = spawnSync("bash", [SCRIPT, "acme"], {
    input: JSON.stringify(LIST),
    encoding: "utf8",
    env: { ...process.env, NAMES_LIST_ROOT: root, KIT_ROOT_NODE: silent },
  });
  assert.equal(r.status, 1);
  assert.match(
    r.stderr,
    /names-list\.mjs check gave no result, so the source wasn't checked\. Nothing changed\./,
  );
  assert.ok(!fs.existsSync(path.dirname(file)));
  printsNoSpelling(r.stdout + r.stderr);
});

test("a list with a problem changes nothing", () => {
  const { run, file } = setup();
  const r = run(
    [],
    JSON.stringify({ people: { A: ["Jo"] }, clients: {}, client_people: {} }),
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /people\.A, spelling 1 is shorter than 3 characters/);
  assert.ok(!fs.existsSync(file));
});

test("no list on standard input changes nothing", () => {
  const { run, file } = setup();
  const r = run([], "");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /nothing on standard input/);
  assert.ok(!fs.existsSync(file));
});

test("a link where the file goes stops the run, and the link stays", () => {
  const { root, run, file } = setup();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const target = path.join(root, "elsewhere.json");
  fs.writeFileSync(target, "keep\n");
  fs.symlinkSync(target, file);
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is a link/);
  assert.equal(fs.readFileSync(target, "utf8"), "keep\n");
});

test("an environment name that isn't one stops the run", () => {
  const { run } = setup();
  const r = run(["../etc"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no environment's name/);
});

test("a cluster with no owner stops the run before anything changes", () => {
  const { root, run, file } = setup();
  fs.writeFileSync(
    path.join(root, "etc/agent-cluster.conf"),
    "COMPUTER=example\n",
  );
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no OWNER/);
  assert.ok(!fs.existsSync(file));
});
