import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { COLIMA_PATH_MAX, UNIX_PATH_MAX, colimaPathErrors, colimaSocketPath } from "./colima-paths.mjs";
import { rcInstance, recursicachatErrors, sealedErrors, sealedGateway } from "./render.mjs";
import { forgejoErrors, forgejoNames } from "../forgejo/render.mjs";

const pathErrors = (errs) => errs.filter((e) => /socket path/.test(e));

test("the socket path is the one Lima makes: the VM's folder, then ssh.sock and 16 more characters", () => {
  const p = colimaSocketPath("/opt/x/home", "rc");
  assert.equal(p, "/opt/x/home/.colima/_lima/colima-rc/ssh.sock.0000000000000000");
  assert.equal(p.length, 61);
  assert.ok(COLIMA_PATH_MAX < UNIX_PATH_MAX, "the kit keeps a margin under the Mac's limit");
});

test("a socket path that reaches the limit fails clearly, naming its length and the path", () => {
  // The long profile a named server had before: a 9-letter name gave a path of exactly 104.
  const name = "abcdefghi";
  const old = colimaPathErrors("recursicachat.instance", `/opt/recursicachat-${name}/home`, `recursicachat-${name}`);
  assert.equal(old.length, 1);
  assert.match(old[0], /^recursicachat\.instance: the Colima VM recursicachat-abcdefghi in \/opt\/recursicachat-abcdefghi\/home would have a socket path of 104 characters, /);
  assert.match(old[0], /A Mac refuses one of 104 or more, and the kit keeps them to 99, so the VM would never start\. Use a shorter name$/);
  assert.deepEqual(colimaPathErrors("x", `/opt/recursicachat-${name}/home`, "rc"), [], "the short profile fits");
  // Exactly at the kit's maximum passes; one more fails.
  const home = (n) => "/" + "h".repeat(n - colimaSocketPath("", "rc").length - 1);
  assert.equal(colimaSocketPath(home(COLIMA_PATH_MAX), "rc").length, COLIMA_PATH_MAX);
  assert.deepEqual(colimaPathErrors("x", home(COLIMA_PATH_MAX), "rc"), []);
  assert.equal(colimaPathErrors("x", home(COLIMA_PATH_MAX + 1), "rc").length, 1);
});

test("a named server's VM is rc, and every allowed name fits with room to spare", () => {
  for (let n = 2; n <= 16; n++) {
    const instance = "a".repeat(n);
    const rc = { instance, backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201 };
    const i = rcInstance(rc);
    assert.equal(i.profile, "rc");
    assert.equal(i.socket, `/opt/recursicachat-${instance}/home/.colima/rc/docker.sock`);
    assert.ok(colimaSocketPath(i.home, i.profile).length <= 90, `${n} letters`);
    assert.deepEqual(pathErrors(recursicachatErrors({ recursicachat: rc })), [], `${n} letters`);
  }
  const first = rcInstance({});
  assert.equal(first.profile, "recursicachat", "the first server keeps its VM");
  assert.equal(colimaSocketPath(first.home, first.profile).length, 84);
});

test("a named Forgejo's VM is fj, and every allowed name fits with room to spare", () => {
  for (let n = 2; n <= 16; n++) {
    const instance = "a".repeat(n);
    const f = forgejoNames({ instance });
    assert.equal(f.profile, "fj");
    assert.ok(colimaSocketPath(`${f.base}/home`, f.profile).length <= 84, `${n} letters`);
    assert.deepEqual(pathErrors(forgejoErrors({ forgejo: { instance } })), [], `${n} letters`);
  }
  assert.equal(forgejoNames({}).profile, "forgejo", "the first Forgejo keeps its VM");
});

test("a sealed stack's gateway VM is gw, and every allowed tenant fits with room to spare", () => {
  for (let n = 1; n <= 16; n++) {
    const site = { site: { sealed: true, tenant: "a".repeat(n), kind: "client" } };
    const g = sealedGateway(site);
    assert.equal(g.profile, "gw");
    assert.ok(colimaSocketPath(g.home, g.profile).length <= 84, `${n} letters`);
    assert.deepEqual(pathErrors(sealedErrors(site)), [], `${n} letters`);
  }
});

test("each validator runs the check on its VM", () => {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(read("./render.mjs"), /colimaPathErrors\("recursicachat\.instance", n\.home, n\.profile\)/);
  assert.match(read("./render.mjs"), /colimaPathErrors\("site\.tenant", g\.home, g\.profile\)/);
  assert.match(read("../forgejo/render.mjs"), /colimaPathErrors\("forgejo\.instance", `\$\{n\.base\}\/home`, n\.profile\)/);
});
