// kit/rc-server.sh rc_reader: as root, who reads site.json and runs the kit's own steps. The tests run
// as an account that isn't root, so every file they make is another account's than root's, which is the
// case rc_reader must refuse; the root case is the kit's install job's, on a real stack.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "rc-server.sh");

/** Sources rc-server.sh and runs rc_reader <kit>, then as_owner id -un, with the environment given. */
function reader(env, kit) {
  const script = `. "$1"; rc_reader "$2"; as_owner echo reader-set`;
  return spawnSync("bash", ["-c", script, "bash", lib, kit], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
}

test("rc_reader: OWNER=root is refused, and says to leave OWNER unset for a stack of root's", () => {
  const r = reader({ OWNER: "root", SITE: "/nonexistent/site.json", KIT_NODE: process.execPath }, here);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /As root, set OWNER to the account that owns the stacks, or leave it unset for a stack whose files are root's alone\./);
});

test("rc_reader: with OWNER unset, a site.json another account owns is refused, by its path", () => {
  const dir = mkdtempSync(join(tmpdir(), "rc-reader-"));
  try {
    const site = join(dir, "site.json");
    writeFileSync(site, "{}\n", { mode: 0o600 });
    const r = reader({ SITE: site, KIT_NODE: process.execPath }, here);
    assert.equal(r.status, 2);
    assert.match(r.stdout, new RegExp(`another account can change ${site.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.`));
    assert.doesNotMatch(r.stdout, /reader-set/, "as_owner is never set");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rc_reader: with OWNER unset, a missing site.json or a link is refused too", () => {
  const dir = mkdtempSync(join(tmpdir(), "rc-reader-"));
  try {
    mkdirSync(join(dir, "stack"));
    const r = reader({ SITE: join(dir, "stack", "site.json"), KIT_NODE: process.execPath }, here);
    assert.equal(r.status, 2);
    assert.match(r.stdout, /root reads site\.json and runs the kit itself, only when no other account can change them/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rc_reader: OWNER set reads as that account, as before", () => {
  const r = spawnSync("bash", ["-c", `. "$1"; rc_reader "$2"; declare -f as_owner`, "bash", lib, here], { encoding: "utf8", env: { PATH: process.env.PATH, OWNER: "person-a", SITE: "/nonexistent/site.json" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /sudo -u "\$OWNER" -H "\$@"/);
});

test("each script that sets up a server's agents takes its reader from rc_reader", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["rc-sync.sh", "rc-service.sh", "rc-session.sh", "rc-check-agent.sh"]) {
    const text = readFileSync(join(here, "..", f), "utf8");
    assert.match(text, /^\s*rc_reader "\$HERE"$/m, f);
    assert.doesNotMatch(text, /as_owner\(\) \{ sudo/, `${f} sets no reader of its own`);
  }
});
