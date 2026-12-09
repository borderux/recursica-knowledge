import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, statSync } from "node:fs";
import { createHash, createPublicKey } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { render, values, fill, programs, demoServer, clearServer, passwordSignin, TEMPLATES, BACKUP_TEMPLATES, DEMO_TEMPLATES } from "./render.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const SITE = {
  recursicachat: {
    google_client_id: "123456-abc123.apps.googleusercontent.com",
    google_domain: "example.com",
    public_url: "https://chat.example.ts.net/",
    node: "/opt/node/v24.0.0/bin/node",
  },
};
const DIRS = { ownerHome: "/Users/owner", kit: "/Users/owner/kit/circlechat", ccDir: "/Users/owner/recursica-stack", ws: "/Users/owner/recursica-workspace" };

test("every template renders with no token left", () => {
  const files = render(SITE, DIRS);
  // Save and reset are a demo environment's alone, so RC, the cluster's own server, gets no rc-snapshot.
  for (const name of [...TEMPLATES.filter((t) => !DEMO_TEMPLATES.includes(t)), "colima-service.sh", "build-pdftext.sh", "rc-clear.mjs"]) {
    assert.ok(files[name], name);
    assert.doesNotMatch(files[name], /@[A-Z_]+@/, name);
  }
  assert.match(files["run.sh"], /^GOOGLE_CLIENT_ID=123456-abc123\.apps\.googleusercontent\.com$/m);
  assert.match(files["run.sh"], /^GOOGLE_DOMAIN=example\.com$/m);
  assert.match(files["run.sh"], /^PUBLIC_URL=https:\/\/chat\.example\.ts\.net$/m, "the trailing slash is dropped");
  assert.match(files["run.sh"], /^export CIRCLECHAT_GOOGLE_CLIENT_ID="\$GOOGLE_CLIENT_ID" CIRCLECHAT_GOOGLE_CLIENT_SECRET_FILE="\$GOOGLE_SECRET_FILE"$/m);
  assert.match(files["run.sh"], /^export CIRCLECHAT_PUBLIC_URL="\$PUBLIC_URL"$/m);
  assert.match(files["run.sh"], /^AGENT_DMS=on$/m, "direct messages to agents stay on when the setting is left out");
  assert.match(files["run.sh"], /^export CIRCLECHAT_AGENT_DIRECT_MESSAGES="\$AGENT_DMS"$/m);
  for (const name of ["backup.sh", "restore-test.sh", "stack-backup.sh", "stack-restore-test.sh"]) {
    assert.match(files[name], /^OWNER_HOME=\/Users\/owner$/m, name);
    assert.match(files[name], /^KIT=\/Users\/owner\/kit\/circlechat$/m, name);
    assert.match(files[name], /^CC_DIR=\/Users\/owner\/recursica-stack$/m, name);
  }
  for (const name of ["stack-backup.sh", "stack-restore-test.sh"]) assert.match(files[name], /^WS=\/Users\/owner\/recursica-workspace$/m, name);
  assert.match(files["rc-deploy.sh"], /^BUILD_NODE=\/opt\/node\/v24\.0\.0\/bin\/node$/m, "rc-deploy builds with root's Node");
  assert.match(files["rc-deploy.sh"], /^BUILD_ACCOUNT=_recursicachat_build$/m, "rc-deploy builds as the server's build account");
  assert.match(files["rc-deploy.sh"], /^BUILD_HOME=\/opt\/recursicachat-build$/m, "in the build account's own home");
  assert.match(files["rc-clear.sh"], /^PROGRAMS=""$/m, "no service has a job: rc-clear stops and starts the server alone");
  assert.equal(files["rc-clear.mjs"], readFileSync(join(here, "rc-clear.mjs"), "utf8"), "copied as it is");
});

test("recursicachat.agent_direct_messages: false turns direct messages to agents off in run.sh, true keeps them on", () => {
  const off = render({ recursicachat: { ...SITE.recursicachat, agent_direct_messages: false } }, DIRS);
  assert.match(off["run.sh"], /^AGENT_DMS=off$/m);
  const on = render({ recursicachat: { ...SITE.recursicachat, agent_direct_messages: true } }, DIRS);
  assert.match(on["run.sh"], /^AGENT_DMS=on$/m);
});

test("recursicachat.archive_only: true makes the server refuse every delete in run.sh; left out or false, it doesn't", () => {
  const files = render(SITE, DIRS);
  assert.match(files["run.sh"], /^ARCHIVE_ONLY=0$/m, "off when the setting is left out");
  assert.match(files["run.sh"], /^export CIRCLECHAT_ARCHIVE_ONLY="\$ARCHIVE_ONLY"$/m);
  assert.match(render({ recursicachat: { ...SITE.recursicachat, archive_only: true } }, DIRS)["run.sh"], /^ARCHIVE_ONLY=1$/m);
  assert.match(render({ recursicachat: { ...SITE.recursicachat, archive_only: false } }, DIRS)["run.sh"], /^ARCHIVE_ONLY=0$/m);
});

// Password sign-in is a trial's alone: its guests are members made through the admin API with
// generated passwords. Every other server, the cluster's own above all, keeps it off.
test("password sign-in: members on a trial's server only, off on every other", () => {
  const named = { ...SITE.recursicachat, instance: "acme", backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201 };
  const cases = [
    ["the cluster's own", SITE, "off"],
    ["internal, said", { ...SITE, site: { kind: "internal" } }, "off"],
    ["a client's", { site: { kind: "client" }, recursicachat: named }, "off"],
    ["a sealed client's", { site: { kind: "client", sealed: true }, recursicachat: named }, "off"],
    ["a demo's", { site: { kind: "demo" }, recursicachat: named }, "off"],
    ["a trial's", { site: { kind: "trial" }, recursicachat: named }, "members"],
  ];
  for (const [what, site, want] of cases) {
    assert.equal(passwordSignin(site), want, what);
    const run = render(site, DIRS)["run.sh"];
    assert.match(run, new RegExp(`^PASSWORD_SIGNIN=${want}$`, "m"), what);
    assert.match(run, /^export CIRCLECHAT_GOOGLE_DOMAIN="\$GOOGLE_DOMAIN" CIRCLECHAT_PASSWORD_SIGNIN="\$PASSWORD_SIGNIN"$/m, what);
    assert.match(run, /^\[\[ "\$PASSWORD_SIGNIN" =~ \^\(members\|off\)\$ \]\] \|\| fail /m, `${what}: run.sh checks the value`);
  }
  // A trial's server gets neither rc-clear nor save and reset: its teardown deletes it.
  const t = render({ site: { kind: "trial" }, recursicachat: named }, DIRS);
  assert.equal(t["rc-clear.sh"], undefined);
  assert.equal(t["rc-snapshot.sh"], undefined);
});

// The label lands in single quotes in run.sh. bash reads the rendered line back exactly as site.json
// wrote the label, with its spaces and its &.
const labelInShell = (run) => {
  const line = run.split("\n").find((l) => l.startsWith("ENVIRONMENT_LABEL="));
  return execFileSync("bash", ["-c", `set -euo pipefail; ${line}; printf %s "$ENVIRONMENT_LABEL"`], { encoding: "utf8" });
};

test("recursicachat.environment_label: run.sh hands the label to the server; left out, the label is empty", () => {
  const files = render(SITE, DIRS);
  assert.match(files["run.sh"], /^ENVIRONMENT_LABEL=''$/m, "empty when the setting is left out");
  assert.match(files["run.sh"], /^export CIRCLECHAT_ENVIRONMENT_LABEL="\$ENVIRONMENT_LABEL"$/m);
  assert.equal(labelInShell(files["run.sh"]), "");
  const label = "Example Co & Sons (EU) - v1.2_b";
  const run = render({ recursicachat: { ...SITE.recursicachat, environment_label: label } }, DIRS)["run.sh"];
  assert.ok(run.includes(`\nENVIRONMENT_LABEL='${label}'\n`), "the label as written, in single quotes");
  assert.equal(labelInShell(run), label, "spaces and & reach the server as written");
  assert.equal(labelInShell(render({ recursicachat: { ...SITE.recursicachat, environment_label: "x".repeat(40) } }, DIRS)["run.sh"]), "x".repeat(40), "40 characters is the most");
});

// The contract between the kit and the server: the task-settings file's exact shape.
test("task-settings.json declares the Model use setting, exactly as the server reads it, with the stall", () => {
  const want = {
    settings: [
      {
        key: "model_use", label: "Model use", default: "local_only",
        choices: [
          { value: "local_only", label: "Local only" },
          { value: "local_then_cloud", label: "Local, then cloud if significantly delayed" },
          { value: "cloud_now", label: "Cloud from the start" },
        ],
      },
    ],
    stall_minutes: 15,
  };
  assert.deepEqual(JSON.parse(render(SITE, DIRS)["task-settings.json"]), want);
  const later = { ...SITE, site: { cloud_models: { stall_minutes: 20 } } };
  assert.deepEqual(JSON.parse(render(later, DIRS)["task-settings.json"]), { ...want, stall_minutes: 20 }, "site.cloud_models.stall_minutes");
  // The server's own checks (keys and values [a-z0-9_]{1,40}, labels at most 80, 2 to 10 choices, the default among them).
  for (const st of want.settings) {
    assert.match(st.key, /^[a-z0-9_]{1,40}$/);
    assert.ok(st.label.length <= 80 && st.choices.length >= 2 && st.choices.length <= 10);
    assert.ok(st.choices.some((c) => c.value === st.default));
    for (const c of st.choices) { assert.match(c.value, /^[a-z0-9_]{1,40}$/); assert.ok(c.label.length <= 80); }
  }
  for (const v of [0, 2000, "15", 1.5]) assert.throws(() => render({ ...SITE, site: { cloud_models: { stall_minutes: v } } }, DIRS), /stall_minutes must be a whole number/, String(v));
});

test("run.sh gives the server its task settings and its gateway listener, on 127.0.0.1 only, when the key file is there", () => {
  const run = render(SITE, DIRS)["run.sh"];
  assert.match(run, /^TASK_SETTINGS_FILE=\/etc\/recursicachat\/task-settings\.json$/m);
  assert.match(run, /^GATEWAY_KEY_FILE=\/etc\/recursicachat\/gateway\.key$/m);
  assert.match(run, /^GATEWAY_PORT=3101$/m);
  assert.match(run, /^  export CIRCLECHAT_TASK_SETTINGS_FILE="\$TASK_SETTINGS_FILE"$/m);
  assert.match(run, /^  export CIRCLECHAT_GATEWAY_PORT="\$GATEWAY_PORT" CIRCLECHAT_GATEWAY_HOST=127\.0\.0\.1 CIRCLECHAT_GATEWAY_KEY_FILE="\$GATEWAY_KEY_FILE"$/m);
  assert.match(run, /root:_recursicachat:440 \] \|\| fail "\$GATEWAY_KEY_FILE must be root:_recursicachat, mode 440"/);
  assert.match(run, /if \[ -e "\$GATEWAY_KEY_FILE" \]; then/, "no key file: no task settings and no listener");
  assert.doesNotMatch(run, /CIRCLECHAT_GATEWAY_KEY=/, "the key itself is never in the environment");
});

// The contract between the kit and the server: the work-roles file's exact shape.
test("work-roles.json holds recursicachat.work_roles exactly as the server reads it, and run.sh names the file", () => {
  const work_roles = { roles: ["Role A", "Role B", "Role C"], new_people: ["Role A"] };
  const files = render({ recursicachat: { ...SITE.recursicachat, work_roles } }, DIRS);
  assert.equal(files["work-roles.json"], JSON.stringify({ roles: ["Role A", "Role B", "Role C"], newPeople: ["Role A"] }, null, 2) + "\n");
  assert.match(files["run.sh"], /^WORK_ROLES=on$/m);
  assert.match(files["run.sh"], /^WORK_ROLES_FILE=\/etc\/recursicachat\/work-roles\.json$/m);
  assert.match(files["run.sh"], /^\[ "\$WORK_ROLES" = off \] \|\| export CIRCLECHAT_WORK_ROLES_FILE="\$WORK_ROLES_FILE"$/m);
  // new_people left out: no role for a new account.
  const none = render({ recursicachat: { ...SITE.recursicachat, work_roles: { roles: ["Role A"] } } }, DIRS);
  assert.deepEqual(JSON.parse(none["work-roles.json"]), { roles: ["Role A"], newPeople: [] });
});

test("with no recursicachat.work_roles, no work-roles.json and the work roles off in run.sh", () => {
  const files = render(SITE, DIRS);
  assert.equal(files["work-roles.json"], undefined);
  assert.match(files["run.sh"], /^WORK_ROLES=off$/m);
  // The roles are off in a run.sh that reads WORK_ROLES=off: the export line is the only one.
  assert.equal(files["run.sh"].match(/CIRCLECHAT_WORK_ROLES_FILE/g).length, 1);
});

test("a bad recursicachat.work_roles stops the render, so the server never gets a file it turns off", () => {
  const bad = [
    ["roles", { roles: [] }],
    ["roles", { roles: Array.from({ length: 33 }, (_, i) => `Role ${i}`) }],
    ["roles[0]", { roles: ["x".repeat(41)] }],
    ["repeats", { roles: ["Role A", "role a"] }],
    ["new_people[0]", { roles: ["Role A"], new_people: ["Role B"] }],
    ["is not a setting", { roles: ["Role A"], newPeople: ["Role A"] }],
    ["must be an object", ["Role A"]],
  ];
  for (const [why, work_roles] of bad) {
    assert.throws(() => render({ recursicachat: { ...SITE.recursicachat, work_roles } }, DIRS), (e) => e.message.includes(why), `${why}: ${JSON.stringify(work_roles)}`);
  }
});

test("run.sh starts the server with the work roles off when it can't read the file, and says so", () => {
  const run = render({ recursicachat: { ...SITE.recursicachat, work_roles: { roles: ["Role A"] } } }, DIRS)["run.sh"];
  assert.match(run, /\[\[ "\$WORK_ROLES" =~ \^\(on\|off\)\$ \]\] \|\| fail "WORK_ROLES must be on or off"/);
  assert.match(run, /can't read \$WORK_ROLES_FILE, so the work roles are off; run the kit's recursicachat\/install\.sh" >&2\n  WORK_ROLES=off$/m);
  assert.match(run, /\[ ! -L "\$WORK_ROLES_FILE" \]/, "never through a link");
});

test("install.sh installs work-roles.json only for the server's account, and removes it when site.json has no block", () => {
  const install = readFileSync(join(here, "install.sh"), "utf8");
  assert.match(install, /install -m 440 -o root -g "\$RC_ACCOUNT" "\$OUT\/work-roles\.json" "\$ETC\/work-roles\.json"/);
  assert.doesNotMatch(install, /install -m 644 [^\n]*work-roles\.json/, "only the server's account reads the work roles");
  assert.match(install, /^elif \[ -e "\$OUT\/work-roles\.json" \]; then$/m);
  assert.match(install, /^  rm -f "\$ETC\/work-roles\.json"$/m);
  assert.match(install, /"\$OUT\/work-roles\.json" \|\| fail "work-roles\.json is not valid JSON"/);
});

// The contract between the kit and the server: the app-tickets file's exact shape, and the key's file.
test("app-tickets.json holds recursicachat.app_tickets as the server reads it, and run.sh names the list and the key", () => {
  const app_tickets = [
    { name: "reports", label: "Reports", url: "https://reports.example.ts.net" },
    { name: "board-2", label: "Team board", url: "https://board.example.ts.net/" },
  ];
  const files = render({ recursicachat: { ...SITE.recursicachat, app_tickets } }, DIRS);
  assert.equal(
    files["app-tickets.json"],
    JSON.stringify([
      { name: "reports", label: "Reports", url: "https://reports.example.ts.net" },
      { name: "board-2", label: "Team board", url: "https://board.example.ts.net" },
    ]) + "\n",
    "one line, each url its origin alone",
  );
  const run = files["run.sh"];
  assert.match(run, /^APP_TICKETS=on$/m);
  assert.match(run, /^APP_TICKETS_FILE=\/etc\/recursicachat\/app-tickets\.json$/m);
  assert.match(run, /^APP_TICKET_KEY_FILE=\/etc\/recursicachat\/app-ticket\.pem$/m);
  assert.match(run, /^\[ -z "\$app_tickets" \] \|\| export CIRCLECHAT_APP_TICKETS="\$app_tickets" CIRCLECHAT_APP_TICKET_KEY="\$APP_TICKET_KEY_FILE"$/m);
  assert.match(run, /root:_recursicachat:440 \]; then\n    echo "run\.sh: \$APP_TICKET_KEY_FILE must be root:_recursicachat, mode 440, so the internal apps are off/);
  assert.match(run, /\[ ! -L "\$APP_TICKET_KEY_FILE" \]/, "never through a link");
  assert.doesNotMatch(run, /cat "\$APP_TICKET_KEY_FILE"/, "run.sh never reads the key itself");
});

test("with no recursicachat.app_tickets, no app-tickets.json and the internal apps off in run.sh", () => {
  const files = render(SITE, DIRS);
  assert.equal(files["app-tickets.json"], undefined);
  assert.match(files["run.sh"], /^APP_TICKETS=off$/m);
  assert.equal(files["run.sh"].match(/CIRCLECHAT_APP_TICKETS=/g).length, 1, "the export line is the only one");
});

test("a bad recursicachat.app_tickets stops the render, so the server never gets a list it turns off", () => {
  const ok = { name: "reports", label: "Reports", url: "https://reports.example.ts.net" };
  const bad = [
    [[], "must list 1 to 20"],
    [{ ...ok }, "must list 1 to 20"],
    [Array.from({ length: 21 }, (_, i) => ({ ...ok, name: `app-${i}` })), "must list 1 to 20"],
    [[{ ...ok, name: "Reports" }], ".name must be"],
    [[{ ...ok, name: "a".repeat(33) }], ".name must be"],
    [[{ ...ok, name: "a b" }], ".name must be"],
    [[ok, { ...ok }], "repeats app_tickets[0]"],
    [[{ ...ok, label: "" }], ".label must be"],
    [[{ ...ok, label: " Reports" }], ".label must be"],
    [[{ ...ok, label: "x".repeat(41) }], ".label must be"],
    [[{ ...ok, url: "http://reports.example.ts.net" }], ".url must be"],
    [[{ ...ok, url: "https://reports.example.ts.net/app" }], ".url must be"],
    [[{ ...ok, url: "https://reports.example.ts.net/?a=1" }], ".url must be"],
    [[{ ...ok, url: "reports" }], ".url must be"],
    [[{ ...ok, roles: ["Designer"] }], ".roles is not a setting"],
  ];
  for (const [app_tickets, why] of bad) {
    assert.throws(() => render({ recursicachat: { ...SITE.recursicachat, app_tickets } }, DIRS), (e) => e.message.includes(why), `${why}: ${JSON.stringify(app_tickets).slice(0, 80)}`);
  }
});

test("install.sh makes the app ticket key once, for the server's account alone, and writes its public key for each app", () => {
  const install = readFileSync(join(here, "install.sh"), "utf8");
  assert.match(install, /^TICKET_KEY="\$ETC\/app-ticket\.pem"$/m);
  assert.match(install, /^TICKET_PUB_DIR="\/etc\/agent-cluster\/app-tickets\$RC_SUFFIX"$/m);
  assert.match(install, /install -m 440 -o root -g "\$RC_ACCOUNT" "\$OUT\/app-tickets\.json" "\$ETC\/app-tickets\.json"/);
  assert.match(install, /^  if \[ ! -e "\$TICKET_KEY" \]; then$/m, "made only when there is none");
  assert.match(install, /\(umask 077 && "\$NODE" "\$HERE\/app-ticket-key\.mjs" generate "\$TICKET_KEY\.new"\)/);
  assert.match(install, /chown root:"\$RC_ACCOUNT" "\$TICKET_KEY\.new" && chmod 440 "\$TICKET_KEY\.new" && mv -f "\$TICKET_KEY\.new" "\$TICKET_KEY"/);
  assert.match(install, /install -m 644 -o root -g wheel "\$OUT\/app-ticket\.pub\.pem" "\$pub"/);
  assert.match(install, /^    pub="\$TICKET_PUB_DIR\/\$app-ticket\.pub\.pem"$/m);
  assert.doesNotMatch(install, /rm -f "\$TICKET_KEY"(?!\.new)/, "the key is never removed");
  assert.doesNotMatch(install, /cat "\$TICKET_KEY"|echo "\$\(cat/, "the key is never printed");
  assert.match(install, /^  rm -f "\$ETC\/app-tickets\.json"$/m, "with no list, the installed list is removed");
});

test("app-ticket-key.mjs makes an Ed25519 key of mode 600, never over a file, and gives its public key and kid", { skip: process.platform === "win32" && "file modes" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "app-ticket-key-"));
  try {
    const key = join(dir, "app-ticket.pem");
    const tool = join(here, "app-ticket-key.mjs");
    const made = spawnSync(process.execPath, [tool, "generate", key], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
    assert.equal(made.stdout, "", "nothing of the key is printed");
    assert.equal(statSync(key).mode & 0o777, 0o600);
    const again = spawnSync(process.execPath, [tool, "generate", key], { encoding: "utf8" });
    assert.notEqual(again.status, 0, "never over a file");
    assert.match(again.stderr, /already exists; nothing was written/);
    const pub = spawnSync(process.execPath, [tool, "public", key], { encoding: "utf8" });
    assert.equal(pub.status, 0, pub.stderr);
    assert.match(pub.stdout, /^-----BEGIN PUBLIC KEY-----\n[\s\S]+\n-----END PUBLIC KEY-----\n$/);
    assert.doesNotMatch(pub.stdout, /PRIVATE/);
    const kid = spawnSync(process.execPath, [tool, "kid", key], { encoding: "utf8" });
    const der = createPublicKey(pub.stdout).export({ type: "spki", format: "der" });
    assert.equal(kid.stdout.trim(), createHash("sha256").update(der).digest("hex").slice(0, 16), "the kid the server's tickets name");
    writeFileSync(join(dir, "not-a-key.pem"), "not a key\n");
    const bad = spawnSync(process.execPath, [tool, "public", join(dir, "not-a-key.pem")], { encoding: "utf8" });
    assert.notEqual(bad.status, 0);
    assert.doesNotMatch(bad.stderr, /not a key/, "never quotes the file");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("install.sh copies the gateway's key into the server's key file only from a plain file with a key's shape", () => {
  const install = readFileSync(join(here, "install.sh"), "utf8");
  assert.match(install, /GW_KEY_SRC="\$GW_STATE\/rc-tasks\.key"/);
  assert.match(install, /GW_STATE="\$\{GW_STATE:-\$CC_DIR\/gateway-state\}"/, "the gateway's state folder, $CC_DIR/gateway-state unless the caller sets GW_STATE");
  assert.match(install, /\[ -L "\$GW_KEY_SRC" \]/, "never through a link");
  assert.match(install, /\^rct_\[0-9a-f\]\{48\}\$/, "only a gateway key's shape");
  assert.match(install, /install -m 440 -o root -g "\$RC_ACCOUNT" "\$OUT\/gateway\.key" "\$ETC\/gateway\.key"/);
  assert.match(install, /install -m 440 -o root -g "\$RC_ACCOUNT" "\$OUT\/task-settings\.json" "\$ETC\/task-settings\.json"/);
  assert.doesNotMatch(install, /install -m 644 [^\n]*task-settings\.json/, "only the server's account reads the task settings");
  assert.doesNotMatch(install, /echo "\$gw_key"/, "the key is never printed");
});

test("rc-clear and rc-snapshot get each service that has a job: its name, job, account, state folder and Kev label folder", () => {
  const services = [
    { name: "example-service", agents: ["designer"], account: "_program", file: "/opt/program/run/token", job: "io.example.program", state: "/opt/program/home/state" },
    { name: "no-state", agents: ["writer"], account: "_other", file: "/opt/other/run/token", job: "io.example.other" },
    { name: "no-job", agents: ["researcher"], account: "_third", file: "/opt/third/run/token" },
  ];
  const site = { recursicachat: { ...SITE.recursicachat, services } };
  const line = "example-service:io.example.program:_program:/opt/program/home/state: no-state:io.example.other:_other::";
  assert.deepEqual(programs(site), { value: line, errs: [] });
  assert.ok(render(site, DIRS)["rc-clear.sh"].split("\n").includes(`PROGRAMS="${line}"`));
  // rc-snapshot gets the same programs, on a demo environment's own server, the only one that has it.
  const demo = { site: { kind: "demo" }, recursicachat: { ...site.recursicachat, instance: "acme", backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201 } };
  assert.ok(render(demo, DIRS)["rc-snapshot.sh"].split("\n").includes(`PROGRAMS="${line}"`));

  // A Kev label folder is the fifth field; rc-clear reads the first four.
  const labels = { ...site, data: { repo: "example-org/example-data" }, recursicachat: { ...site.recursicachat, services: [{ ...services[0], kev_labels: "/opt/program/kev-labels" }] } };
  assert.deepEqual(programs(labels), { value: "example-service:io.example.program:_program:/opt/program/home/state:/opt/program/kev-labels", errs: [] });

  // The kit's site check holds each shape: nothing that fails it reaches the root script.
  const bad = [
    [{ job: "io.example.program; id" }, "job must be"],
    [{ job: "io.recursica.recursicachat-backup" }, "not one of the server's own"],
    [{ name: "two words" }, "name must be"],
    [{ account: "$(id)" }, "account must be"],
    [{ state: "relative/state" }, "state must be"],
    [{ state: "/opt/my program" }, "state must be"],
    [{ state: "/opt/program/state", job: undefined }, "state needs job"],
    [{ shell: "/bin/sh" }, "shell is not a setting"],
  ];
  for (const [change, why] of bad) {
    const entry = { ...services[0], ...change };
    const { value, errs } = programs({ recursicachat: { services: [entry] } });
    assert.equal(value, "", JSON.stringify(change));
    assert.ok(errs.some((e) => e.includes(why)), `${JSON.stringify(change)}: ${errs.join(" | ")}`);
    assert.throws(() => render({ recursicachat: { ...SITE.recursicachat, services: [entry] } }, DIRS), JSON.stringify(change));
  }
});

// sudo recursicachat/install.sh stopped on a site.json that the kit's own setup accepted: "gateway.routes:
// "judge" is not one of site.json's routes" and "needs site.gateway_local_port". The check got no site.
test("a service with a gateway block passes when site.json has its routes and the gateway's port", () => {
  const example = JSON.parse(readFileSync(join(here, "..", "site.example.json"), "utf8"));
  const site = structuredClone(example);
  site.site.gateway_local_port = 4005;
  site.routes.judge = ["machine-2/ollama/large-local"];
  site.recursicachat = { ...SITE.recursicachat, services: [{ name: "example-service", agents: ["designer"], account: "_program", file: "/opt/program/run/token", job: "io.example.program", gateway: { routes: ["judge"], max_parallel: 4, daily_requests: 5000 } }] };
  assert.deepEqual(programs(site), { value: "example-service:io.example.program:_program::", errs: [] });
  assert.ok(render(site, DIRS)["rc-clear.sh"].includes('PROGRAMS="example-service:io.example.program:_program::"'));
  // A route site.json lacks still fails, against the real site.
  site.recursicachat.services[0].gateway.routes = ["no-such-route"];
  assert.ok(programs(site).errs.some((e) => e.includes('"no-such-route" is not one of site.json\'s routes')));
});

test("the colima service is the kit's own script, not a second copy", () => {
  assert.equal(render(SITE, DIRS)["colima-service.sh"], readFileSync(join(here, "..", "kit", "colima-service.sh"), "utf8"));
});

test("the PDF text reader: built and recorded by build-pdftext.sh, checked by run.sh and run by its image ID", () => {
  const files = render(SITE, DIRS);
  const build = files["build-pdftext.sh"];
  assert.equal(build, fill(readFileSync(join(here, "build-pdftext.sh"), "utf8"), values(SITE, DIRS).values), "the template, with the first server's names");
  assert.match(build, /^BASE=\/opt\/recursicachat$/m);
  assert.match(build, /has a base image not pinned by digest/, "it refuses an unpinned base");
  assert.match(build, /DOCKER_HOST="unix:\/\/\$SOCK"/, "on the server's own VM");
  assert.match(build, /ID_FILE="\$BASE\/pdftext\.image-id"/);
  assert.match(build, /^dk run --rm --network none --user 65534:65534/m, "the tools answer, with no network");
  assert.match(build, /^dk\(\) \{ \/usr\/bin\/sudo -u "\$ACCOUNT" -H \/usr\/bin\/env [^\n]*\/opt\/recursica-tools\/bin\/docker "\$@"; \}$/m, "docker runs as the server's account, never as root");
  assert.match(build, /^ACCOUNT=_recursicachat$/m);
  const run = files["run.sh"];
  assert.match(run, /^PDF_ID_FILE=\/opt\/recursicachat\/pdftext\.image-id$/m);
  assert.match(run, /is not the recorded image \(have: \$\{pdf_have:-none\}\); run sudo \/opt\/recursicachat\/bin\/build-pdftext\.sh/);
  assert.match(run, /^\[ -z "\$pdf_id" \] \|\| export CIRCLECHAT_PDF_IMAGE="\$pdf_id"$/m, "the server runs the recorded ID");
});

test("a missing or badly shaped value is refused", () => {
  const bad = [
    [{ ...SITE.recursicachat, google_client_id: undefined }, "google_client_id"],
    [{ ...SITE.recursicachat, google_client_id: "x; rm -rf /" }, "google_client_id"],
    [{ ...SITE.recursicachat, google_domain: "example.com evil" }, "google_domain"],
    [{ ...SITE.recursicachat, public_url: "http://chat.example.ts.net" }, "public_url"],
    [{ ...SITE.recursicachat, public_url: "https://chat.example.ts.net/$(id)" }, "public_url"],
    [{ ...SITE.recursicachat, node: undefined }, "recursicachat.node"],
    [{ ...SITE.recursicachat, node: "node; id" }, "recursicachat.node"],
    [{ ...SITE.recursicachat, agent_direct_messages: "off" }, "agent_direct_messages"],
    [{ ...SITE.recursicachat, agent_direct_messages: 0 }, "agent_direct_messages"],
    [{ ...SITE.recursicachat, archive_only: "yes" }, "archive_only"],
    [{ ...SITE.recursicachat, archive_only: 1 }, "archive_only"],
    [{ ...SITE.recursicachat, environment_label: "x".repeat(41) }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: "" }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: " Staging" }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: "Staging " }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: "it's" }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: 'a"b' }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: "a$b" }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: "$(id)" }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: "a\nb" }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: "a\\b" }, "environment_label"],
    [{ ...SITE.recursicachat, environment_label: 1 }, "environment_label"],
  ];
  for (const [rc, key] of bad) {
    const { errs } = values({ recursicachat: rc }, DIRS);
    assert.ok(errs.some((e) => e.includes(key)), `${key}: ${JSON.stringify(rc)}`);
  }
  assert.ok(values(SITE, { ...DIRS, kit: "/Users/owner/my kit" }).errs.length, "a path with a space");
  assert.ok(values(SITE, { ...DIRS, ccDir: "relative" }).errs.length, "a relative path");
  assert.ok(values(SITE, { ...DIRS, ws: undefined }).errs.length, "no workspace");
  assert.throws(() => render({}, DIRS), /google_client_id/);
});

test("a token with no value throws", () => {
  assert.throws(() => fill("A=@NOPE@", {}), /@NOPE@/);
});

test("no template names a real host, domain or account", () => {
  // The kit is public: each value comes from site.json or the installing account.
  for (const name of TEMPLATES) {
    const text = readFileSync(join(here, name), "utf8");
    assert.doesNotMatch(text, /\.apps\.googleusercontent\.com(?!\$)/, `${name}: a client ID`);
    assert.doesNotMatch(text, /\btail[0-9a-f]{4,}\b|\.ts\.net/, `${name}: a tailnet name`);
    assert.doesNotMatch(text, /\/Users\/[^/@\s"]+/, `${name}: a home folder`);
  }
});

const engineFiles = (text) => {
  const m = text.match(/^ENGINE_FILES=\(\n([\s\S]*?)\n\)$/m);
  assert.ok(m, "ENGINE_FILES");
  return m[1].split("\n").map((l) => l.trim().replace(/^'|'$/g, ""));
};

test("backup.sh leaves out the engine settings that restore-test.sh checks for", () => {
  const backup = engineFiles(readFileSync(join(here, "backup.sh"), "utf8"));
  const restore = engineFiles(readFileSync(join(here, "restore-test.sh"), "utf8"));
  assert.deepEqual(backup, restore);
  for (const f of [".hermes/.env", ".hermes/config.yaml", ".openclaw/openclaw.json", ".config/opencode/opencode.json"]) {
    assert.ok(backup.includes(`./agents/*/home/${f}`), f);
  }
});

test("the guard checks the archive that restic stores", () => {
  const text = readFileSync(join(here, "backup.sh"), "utf8");
  const at = (s) => {
    const i = text.indexOf(s);
    assert.ok(i >= 0, s);
    return i;
  };
  assert.ok(at('tar -cf "$TAR" "${excludes[@]}" @"$ARCHIVE"') < at('STEP="archive check"'));
  assert.ok(at('STEP="archive check"') < at('< "$TAR"'), "restic reads the checked tar");
  assert.match(text, /grep -a -c -F -f "\$secret" "\$TAR"/);
  assert.match(text, /\(master\\\.key\|\[\^\/\]\*\\\.key\|seed\\\.json\|\\\.env\)\$/, "the name check is kept");
});

// The exclude itself needs bsdtar (macOS tar), which reads one archive into another with @.
const bsdtar = ["tar", "bsdtar"].find((t) => /bsdtar/.test(spawnSync(t, ["--version"], { encoding: "utf8" }).stdout ?? ""));
test("bsdtar leaves out exactly the engine settings", { skip: !bsdtar && "no bsdtar" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "rc-backup-test-"));
  try {
    const root = join(dir, "r");
    const keep = ["circlechat.db", "files/f", "agents/a_1/home/.hermes/SOUL.md", "agents/a_1/home/.hermes/skills/s/config.yaml", "agents/a_1/home/work/.hermes/config.yaml", "agents/a_1/home/work/.env.example"];
    const drop = ["agents/a_1/home/.hermes/.env", "agents/a_1/home/.hermes/config.yaml", "agents/a_2/home/.openclaw/openclaw.json", "agents/a_2/home/.config/opencode/opencode.json"];
    for (const f of [...keep, ...drop]) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), "x");
    }
    execFileSync(bsdtar, ["-czf", join(dir, "a.tgz"), "-C", root, "."]);
    const excludes = engineFiles(readFileSync(join(here, "backup.sh"), "utf8")).flatMap((f) => ["--exclude", f]);
    execFileSync(bsdtar, ["-cf", join(dir, "b.tar"), ...excludes, `@${join(dir, "a.tgz")}`]);
    const list = execFileSync(bsdtar, ["-tf", join(dir, "b.tar")], { encoding: "utf8" }).split("\n");
    for (const f of keep) assert.ok(list.includes(`./${f}`), `kept ${f}`);
    for (const f of drop) assert.ok(!list.includes(`./${f}`), `left out ${f}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// CircleChat 1.x's nightly backup held site.json and the workspace. 1.x is gone, so stack-backup.sh
// backs them up, and stack-restore-test.sh proves the backup restores.
test("the stack's files: their own repository, the server's restic password, and a restore test that reads the same repository", () => {
  const backup = readFileSync(join(here, "stack-backup.sh"), "utf8");
  const restore = readFileSync(join(here, "stack-restore-test.sh"), "utf8");
  const server = readFileSync(join(here, "backup.sh"), "utf8");
  const tag = (t) => /^TAG=(\S+)/m.exec(t)[1];
  assert.equal(tag(backup), "stack-files");
  assert.equal(tag(restore), tag(backup), "the restore test reads the backup's repository");
  assert.notEqual(tag(backup), tag(server), "a repository of its own, apart from the server's");
  for (const t of [backup, restore]) {
    assert.match(t, /^PW_FILE=\/etc\/recursicachat\/restic\.password$/m, "the server's password: one secret for both");
    assert.match(t, /^export RESTIC_REPOSITORY="rclone:\$BACKUP_REMOTE\/\$TAG"$/m);
    assert.match(t, /^WS=@WS@$/m);
    // A script installed before migrate-off-1x.sh moved the folders follows the move.
    assert.ok(t.includes('[ -L "$WS" ] && [ -d "$OWNER_HOME/recursica-workspace" ] && [ ! -L "$OWNER_HOME/recursica-workspace" ] && WS="$OWNER_HOME/recursica-workspace"'));
    assert.ok(t.includes('[ -L "$CC_DIR" ] && [ -d "$OWNER_HOME/recursica-stack" ] && [ ! -L "$OWNER_HOME/recursica-stack" ] && CC_DIR="$OWNER_HOME/recursica-stack"'));
    assert.match(t, /^SITE="\$CC_DIR\/site\.json"$/m);
  }
  assert.match(backup, /restic backup --tag "\$TAG" --host "\$HOST" "\$\{EXCLUDES\[@\]\}" "\$SITE" "\$WS"/);
  // what the backup leaves out, it also leaves out of its checks, and the restore test fails on a .env
  for (const x of ["node_modules", ".env", "'.env.*'", ".DS_Store"]) assert.ok(backup.includes(`--exclude ${x}`), x);
  assert.ok(backup.includes(`-name node_modules -o -name .env -o -name '.env.*' -o -name .DS_Store \\) -prune`), "the file check leaves out what restic leaves out");
  assert.ok(restore.includes(`-name .env -o -name '.env.*' -o -name master.key -o -name '*.key' -o -name seed.json`), "the restore test fails on a .env or a key-named file");
  // the backup refuses a key-named file and the secrets' values before restic runs
  assert.ok(backup.indexOf('STEP="file check"') < backup.indexOf('STEP="restic backup"'));
  for (const t of [backup, restore]) for (const f of ["$KEY_FILE", "$PW_FILE"]) assert.ok(t.includes(`for secret in "${"$"}KEY_FILE" "${"$"}PW_FILE"`), f);
  // the restore test: every file back, the kit's site check and the app; Kev no longer lives in the workspace
  assert.match(restore, /restic restore --tag "\$TAG" latest --target "\$OUT"/);
  assert.match(restore, /^"\$NODE" "\$KIT\/kit\/render\.mjs" "\$R_SITE"/m);
  assert.doesNotMatch(restore, /\$R_WS\/kev/);
});

test("the stack's jobs: nightly at 04:00 after the server's backup, a monthly restore test, and labels install.sh reloads without touching the server", () => {
  const job = (name) => readFileSync(join(here, name), "utf8");
  const nightly = job("io.recursica.stack-backup.plist");
  const monthly = job("io.recursica.stack-restore-test.plist");
  assert.match(nightly, /<string>io\.recursica\.stack-backup<\/string>/);
  assert.match(nightly, /<key>Hour<\/key><integer>4<\/integer>\s*<key>Minute<\/key><integer>0<\/integer>/);
  assert.match(nightly, /\/opt\/recursicachat\/bin\/stack-backup\.sh/);
  assert.match(monthly, /<string>io\.recursica\.stack-restore-test<\/string>/);
  assert.match(monthly, /<key>Day<\/key><integer>1<\/integer>\s*<key>Hour<\/key><integer>5<\/integer>\s*<key>Minute<\/key><integer>30<\/integer>/);
  assert.match(monthly, /\/opt\/recursicachat\/bin\/stack-restore-test\.sh/);
  // install.sh loads a changed *-backup or *-restore-test job at once, and installs both scripts
  const install = readFileSync(join(here, "install.sh"), "utf8");
  assert.match(install, /\*-backup \| \*-restore-test\)/);
  assert.match(install, /^for f in [^\n]*\bstack-backup\.sh stack-restore-test\.sh\b/m);
  for (const t of ["stack-backup.sh", "stack-restore-test.sh", "io.recursica.stack-backup.plist", "io.recursica.stack-restore-test.plist"]) assert.ok(TEMPLATES.includes(t), t);
});

// The jobs post only on trouble (or a passed restore test), so each post's result goes to the job's
// log, never to /dev/null, and each run records its result for the morning summary
// (cluster/daily-summary.mjs).
test("the backups and restore tests log each post's result, log a success line, and record ok or failed", () => {
  const jobs = { "backup.sh": "recursicachat-backup", "stack-backup.sh": "stack-backup", "restore-test.sh": "recursicachat-restore-test", "stack-restore-test.sh": "stack-restore-test" };
  for (const [file, job] of Object.entries(jobs)) {
    const t = readFileSync(join(here, file), "utf8");
    assert.match(t, /^  CC_DIR="\$CC_DIR" "\$NODE" "\$KIT\/kit\/slack\.mjs" "\$1" \|\| true$/m, file);
    assert.doesNotMatch(t, /slack\.mjs[^\n]*\/dev\/null/, file);
    assert.ok(t.includes(`status() { "$NODE" "$KIT/kit/job-status.mjs" ${job} "$1" "$2" || true; }`), file);
    assert.match(t, /^trap '\[ "\$BASH_SUBSHELL" -gt 0 \] \|\| \{ say "[^\n]*"; status failed "at step: \$STEP"; \}' ERR$/m, `${file}: a failure is recorded`);
    assert.match(t, /^status ok "/m, `${file}: a success is recorded`);
  }
  for (const file of ["backup.sh", "stack-backup.sh"]) {
    const t = readFileSync(join(here, file), "utf8");
    assert.match(t, /^restic backup [^\n]*\| tee "\$WORK\/restic\.out"$/m, `${file}: restic's output still reaches the log`);
    assert.match(t, /^echo "\$\(date -u \+%FT%TZ\) Backup of [^\n]* done: snapshot \$\{SNAP:-saved\}, \$N [a-z ]+\."$/m, `${file}: the success line names the snapshot`);
  }
  for (const file of ["restore-test.sh", "stack-restore-test.sh"]) assert.match(readFileSync(join(here, file), "utf8"), /^fail\(\) \{ say "[^\n]*"; status failed "\$1"; exit 1; \}$/m, file);
  const rustdesk = readFileSync(join(here, "..", "rustdesk", "backup-rustdesk.sh"), "utf8");
  assert.doesNotMatch(rustdesk, /post\.mjs[^\n]*>\/dev\/null/);
});

const NAMED = { recursicachat: { ...SITE.recursicachat, instance: "acme", backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201 } };

test("instance.env holds today's names when no instance is set", () => {
  assert.equal(render(SITE, DIRS)["instance.env"], "RC_BASE=/opt/recursicachat\nRC_ETC=/etc/recursicachat\nRC_LOG=/var/log/recursicachat\nRC_ACCOUNT=_recursicachat\nRC_LABEL=io.recursica.recursicachat\nRC_PROFILE=recursicachat\nRC_SUFFIX=\nRC_BUILD_ACCOUNT=_recursicachat_build\nRC_BUILD_HOME=/opt/recursicachat-build\n");
});

const DEMO = { site: { kind: "demo", tenant: "acme" }, recursicachat: NAMED.recursicachat };

test("save and reset are a demo environment's alone: only a named server of a demo stack gets rc-snapshot", () => {
  const snapshot = render(DEMO, DIRS)["rc-snapshot.sh"];
  assert.ok(demoServer(DEMO));
  assert.doesNotMatch(snapshot, /@[A-Z_]+@/);
  // the script knows its instance, for its environment's pause and saves, and its stack's kind
  assert.ok(snapshot.split("\n").includes('INSTANCE="-acme"'));
  assert.ok(snapshot.split("\n").includes('KIND="demo"'));
  // Only the lines that tell RC by its names hold the first server's names.
  const rcLines = snapshot.split("\n").filter((l) => l.includes("RC_OWN=1"));
  assert.equal(rcLines.length, 3, "RC's folder, job and port");
  const rest = snapshot.split("\n").filter((l) => !l.includes("RC_OWN=1")).join("\n");
  assert.doesNotMatch(rest, /\/opt\/recursicachat(?!-acme)\b|\/etc\/recursicachat(?!-acme)\b|\/var\/log\/recursicachat(?!-acme)\b|\b_recursicachat(?!_acme)\b|io\.recursica\.recursicachat(?!-acme)\b|127\.0\.0\.1:3100\b/);
  // RC, the cluster's own server, even in a stack marked demo; a named server of a client stack, of
  // the cluster's own kind, or of a stack with no kind
  const none = {
    rc: SITE,
    "rc in a demo stack": { ...SITE, site: { kind: "demo" } },
    client: { site: { kind: "client", tenant: "acme" }, recursicachat: NAMED.recursicachat },
    internal: { site: { kind: "internal" }, recursicachat: NAMED.recursicachat },
    "no kind": NAMED,
  };
  for (const [what, site] of Object.entries(none)) {
    assert.equal(demoServer(site), false, what);
    assert.equal(render(site, DIRS)["rc-snapshot.sh"], undefined, what);
  }
  // A kind that would break the root script's quotes stops the render.
  assert.match(values({ ...DEMO, site: { kind: 'demo"; x' } }, DIRS).errs.join("\n"), /site\.kind must be/);
});

test("a named server: its own names in every file, its own port, and no backup jobs", () => {
  const files = render(NAMED, DIRS);
  assert.equal(files["instance.env"], "RC_BASE=/opt/recursicachat-acme\nRC_ETC=/etc/recursicachat-acme\nRC_LOG=/var/log/recursicachat-acme\nRC_ACCOUNT=_recursicachat_acme\nRC_LABEL=io.recursica.recursicachat-acme\nRC_PROFILE=rc\nRC_SUFFIX=-acme\nRC_BUILD_ACCOUNT=_recursicachat_acme_build\nRC_BUILD_HOME=/opt/recursicachat-acme-build\n");
  assert.deepEqual(Object.keys(files).sort(), ["build-pdftext.sh", "colima-service.sh", "instance.env", "io.recursica.recursicachat-acme-colima.plist", "io.recursica.recursicachat-acme.plist", "lima-override.yaml", "rc-clear.mjs", "rc-clear.sh", "rc-deploy.sh", "run.sh", "task-settings.json"]);
  for (const t of BACKUP_TEMPLATES) assert.ok(TEMPLATES.includes(t), t);
  for (const [name, text] of Object.entries(files)) {
    assert.doesNotMatch(text, /@[A-Z_]+@/, name);
    if (name === "colima-service.sh" || name === "rc-clear.mjs") continue;
    // No name of the first server is left: each one carries the instance.
    assert.doesNotMatch(text, /\/opt\/recursicachat(?!-acme)\b|\/etc\/recursicachat(?!-acme)\b|\/var\/log\/recursicachat(?!-acme)\b|\b_recursicachat(?!_acme)\b|io\.recursica\.recursicachat(?!-acme)\b|127\.0\.0\.1:3100\b/, name);
  }
  assert.match(files["run.sh"], /^export CIRCLECHAT_DATA="\$DATA" CIRCLECHAT_HOST=127\.0\.0\.1 CIRCLECHAT_PORT=3200$/m);
  assert.match(files["run.sh"], /^SOCK="\$HOME_DIR\/\.colima\/rc\/docker\.sock"$/m);
  assert.match(files["io.recursica.recursicachat-acme.plist"], /<key>Label<\/key><string>io\.recursica\.recursicachat-acme<\/string>/);
  assert.match(files["io.recursica.recursicachat-acme-colima.plist"], /<key>UserName<\/key><string>_recursicachat_acme<\/string>/);
  assert.match(files["rc-deploy.sh"], /^BASE=\/opt\/recursicachat-acme$/m);
  assert.match(files["rc-deploy.sh"], /^BUILD_ACCOUNT=_recursicachat_acme_build$/m, "a build account of its own, apart from the first server's");
  assert.match(files["rc-deploy.sh"], /^BUILD_HOME=\/opt\/recursicachat-acme-build$/m);
});

test("a named server gets its own recursicachat.environment_label in its run.sh", () => {
  assert.match(render(NAMED, DIRS)["run.sh"], /^ENVIRONMENT_LABEL=''$/m, "empty when the setting is left out");
  const run = render({ recursicachat: { ...NAMED.recursicachat, environment_label: "Acme & Co" } }, DIRS)["run.sh"];
  assert.match(run, /^ENVIRONMENT_LABEL='Acme & Co'$/m);
  assert.match(run, /^export CIRCLECHAT_ENVIRONMENT_LABEL="\$ENVIRONMENT_LABEL"$/m);
  assert.equal(labelInShell(run), "Acme & Co");
});

test("a named server's settings are checked before any name is made", () => {
  const bad = { recursicachat: { ...NAMED.recursicachat, backups: true } };
  assert.match(values(bad, DIRS).errs.join("\n"), /runs no backups yet/);
  assert.throws(() => render(bad, DIRS), /runs no backups yet/);
  assert.throws(() => render({ recursicachat: { ...NAMED.recursicachat, instance: "Acme;x" } }, DIRS), /recursicachat\.instance must be/);
});

test("with no instance the files render as they did: the first server's names and port", () => {
  const files = render(SITE, DIRS);
  assert.ok(files["io.recursica.recursicachat.plist"] && files["io.recursica.recursicachat-colima.plist"] && files["io.recursica.recursicachat-backup.plist"]);
  assert.match(files["run.sh"], /^APP=\/opt\/recursicachat\/app$/m);
  assert.match(files["run.sh"], /CIRCLECHAT_PORT=3100$/m);
  assert.match(files["rc-clear.sh"], /\/usr\/local\/bin\/rc-clear\b|sudo rc-clear\b/);
});

// The backups and restore tests run as root, so they run nothing the owner's account can change: the
// kit from root's own copy (install.sh renders KIT as /opt/recursica-kit/current/circlechat), Node from
// the server's root-only folder, the system's tools, and root's pinned restic and rclone
// (kit/root-tools.mjs). Homebrew's folder, which the owner owns, is not on PATH.
test("the backups and restore tests run the kit from root's copy, on the server's Node, with no Homebrew on PATH", () => {
  for (const file of ["backup.sh", "stack-backup.sh", "restore-test.sh", "stack-restore-test.sh"]) {
    const t = readFileSync(join(here, file), "utf8");
    assert.match(t, /^NODE=\/opt\/recursicachat\/node\/v[0-9.]+\/bin\/node$/m, `${file}: NODE is the server's Node`);
    assert.match(t, /^export PATH=\/usr\/bin:\/bin:\/usr\/sbin:\/sbin$/m, `${file}: no Homebrew on PATH`);
    assert.ok(t.indexOf("NODE=") < t.indexOf("say() {"), `${file}: NODE is set before say() uses it`);
    // every Node call names $NODE or the full path; none finds `node` on PATH
    const code = t.split("\n").filter((l) => !/^\s*(#|\/\/)/.test(l)).join("\n");
    assert.doesNotMatch(code, /(^|[\s;&|(])node\s+("|-)/m, `${file}: no bare node`);
  }
  const install = readFileSync(join(here, "install.sh"), "utf8");
  assert.match(install, /^KIT_COPY="\$KIT_RUN\/circlechat"$/m);
  assert.match(install, /--kit "\$KIT_COPY"/);
  assert.doesNotMatch(install, /--kit "\$KIT"/);
  for (const f of ["kit/slack.mjs", "kit/job-status.mjs", "kit/env-file.sh", "kit/render.mjs"]) assert.ok(install.includes(f), `install.sh checks ${f} in root's copy`);
  assert.match(install, /root_only_path "\$KIT_COPY\/\$f" \|\| fail/);
});

// rc-clear deletes a server's work. A client's server, a sealed one and one set to archive only keep
// all of it, archived, so they never get rc-clear: neither its command nor its database work, unless
// rc-snapshot (a demo's alone) needs that. The command they would have refuses there too (rc-clear.test.mjs).
test("rc-clear is rendered only for the cluster's own server and a demo's, never a client's, a sealed one or one set to archive only", () => {
  const named = { ...SITE.recursicachat, instance: "acme", backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201 };
  const cases = [
    ["the cluster's own", SITE, true],
    ["internal, said", { ...SITE, site: { kind: "internal" } }, true],
    ["a demo's", { site: { kind: "demo" }, recursicachat: named }, true],
    ["a client's", { site: { kind: "client" }, recursicachat: named }, false],
    ["a sealed client's", { site: { kind: "client", sealed: true }, recursicachat: named }, false],
    ["a sealed demo's", { site: { kind: "demo", sealed: true }, recursicachat: named }, false],
    ["the cluster's own, archive only", { recursicachat: { ...SITE.recursicachat, archive_only: true } }, false],
    ["a demo's, archive only", { site: { kind: "demo" }, recursicachat: { ...named, archive_only: true } }, false],
  ];
  for (const [what, site, gets] of cases) {
    assert.equal(clearServer(site), gets, what);
    const files = render(site, DIRS);
    assert.equal(Boolean(files["rc-clear.sh"]), gets, `${what}: rc-clear.sh`);
    // rc-snapshot, a demo's alone, uses rc-clear's database work.
    assert.equal(Boolean(files["rc-clear.mjs"]), gets || demoServer(site), `${what}: rc-clear.mjs`);
  }
  const lines = (site) => render(site, DIRS)["rc-clear.sh"].split("\n");
  assert.ok(lines(SITE).includes('SITE_KIND="internal"') && lines(SITE).includes('SEALED="0"') && lines(SITE).includes('ARCHIVE_ONLY="0"'));
  assert.ok(lines({ site: { kind: "demo" }, recursicachat: named }).includes('SITE_KIND="demo"'));
});
