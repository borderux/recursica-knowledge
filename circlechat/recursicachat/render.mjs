// Renders the RecursicaChat 2.0 server's scripts and launchd jobs from site.json. install.sh runs it
// as root and installs what it writes. Each @TOKEN@ in a template gets one value:
//
//   GOOGLE_CLIENT_ID  site.json recursicachat.google_client_id   run.sh
//   GOOGLE_DOMAIN     site.json recursicachat.google_domain      run.sh
//   PUBLIC_URL        site.json recursicachat.public_url         run.sh
//   AGENT_DMS         site.json recursicachat.agent_direct_messages: run.sh
//                     on (true, or left out) or off (false)
//   WORK_ROLES        site.json recursicachat.work_roles: run.sh
//                     on (set) or off (left out)
//   APP_TICKETS       site.json recursicachat.app_tickets:       run.sh
//                     on (set) or off (left out)
//   ARCHIVE_ONLY      site.json recursicachat.archive_only: run.sh; rc-clear.sh refuses on 1
//                     1 (true) or 0 (false, or left out)
//   SEALED            site.json site.sealed:                     rc-clear.sh refuses on 1
//                     1 (true) or 0 (false, or left out)
//   ENVIRONMENT_LABEL site.json recursicachat.environment_label: run.sh
//                     the label, or empty (left out)
//   OWNER_HOME        the owner's home folder                     backup.sh, restore-test.sh, stack-*.sh
//   KIT               root's copy of the kit's circlechat folder backup.sh, restore-test.sh, stack-*.sh
//   CC_DIR            the stack's folder                          backup.sh, restore-test.sh, stack-*.sh
//   WS                the agents' workspace                       stack-*.sh
//   BUILD_NODE        site.json recursicachat.node                rc-deploy.sh: root's Node, which builds
//   PROGRAMS          site.json recursicachat.services            rc-clear.sh, rc-snapshot.sh: each entry
//                                                                with a "job"
//   GATEWAY_PORT      site.json recursicachat.gateway_listener_port, run.sh
//                     or kit/render.mjs RC_GATEWAY_LISTENER_PORT
//   SITE_KIND         site.json site.kind, or internal            rc-snapshot.sh: only demo saves;
//                                                                 rc-clear.sh: only internal or demo
//   PASSWORD_SIGNIN   site.json site.kind:                        run.sh
//                     members for a trial (passwordSignin), off for every other kind
//
// The server's own names, from site.json recursicachat.instance (kit/render.mjs rcInstance). With no
// instance, each is today's name, so the files render as before:
//   RC_BASE      /opt/recursicachat[-<instance>]           the server's folder, also in lima-override.yaml
//   RC_ETC       /etc/recursicachat[-<instance>]           the server's keys
//   RC_LOG       /var/log/recursicachat[-<instance>]       rc-deploy's, rc-clear's and rc-snapshot's logs
//   RC_ACCOUNT   _recursicachat[_<instance>]               the server's account
//   RC_LABEL     io.recursica.recursicachat[-<instance>]   the server's launchd job, and the start of
//                                                          its other jobs' labels and file names
//   RC_PROFILE   recursicachat, or rc for a named server       the server's Colima profile (kit/colima-paths.mjs)
//   RC_PORT      the port of site.json recursicachat.url, or 3100
//   RC_SUFFIX    "" or -<instance>                          rc-deploy's, rc-clear's and rc-snapshot's command names
//   RC_BUILD_ACCOUNT  _recursicachat[_<instance>]_build      the account rc-deploy builds as
//   RC_BUILD_HOME     /opt/recursicachat[-<instance>]-build  its home, where it builds
// A named server runs no backups (recursicachat.backups false), so its backup jobs aren't rendered.
// instance.env holds the same names for install.sh.
//
// Save and reset (rc-snapshot.sh) are for a demo environment's own server only: a named server of a
// stack whose site.kind is demo (demoServer). For any other server, RC, the cluster's own, above all,
// rc-snapshot.sh isn't rendered, and install.sh removes a copy an earlier kit installed.
//
// rc-clear deletes a server's work, so it is never on a server whose work is only ever archived: a
// client's (site.kind client), a sealed one (site.sealed) or one set to archive only
// (recursicachat.archive_only). Only the cluster's own server and a demo's get it (clearServer).
// For any other, rc-clear.sh isn't rendered, and install.sh removes a copy and link an earlier kit
// installed. rc-clear.sh also refuses at its start on such a server (SITE_KIND, SEALED, ARCHIVE_ONLY).
//
// It also writes task-settings.json, the task settings the server offers on each task
// (CIRCLECHAT_TASK_SETTINGS_FILE): the kit's "Model use" setting and the stall, from site.json's
// site.cloud_models.stall_minutes (kit/render.mjs taskSettings).
//
// With recursicachat.work_roles, it also writes work-roles.json, the work roles an admin gives people
// and the roles each new account gets (CIRCLECHAT_WORK_ROLES_FILE, kit/render.mjs workRoles).
//
// With recursicachat.app_tickets, it also writes app-tickets.json, the internal apps people with a work
// role open from the sidebar with a signed ticket (CIRCLECHAT_APP_TICKETS, kit/render.mjs appTickets).
// install.sh makes the key that signs the tickets with app-ticket-key.mjs.
//
// Every value is checked against a strict shape, because it lands in a root script.
//
//   node render.mjs --site <site.json> --out <dir> --owner-home <dir> --kit <dir> --cc-dir <dir> --ws <dir>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RC_ENVIRONMENT_LABEL, appTickets, appTicketsErrors, rcInstance, rcPort, rcServiceErrors, recursicachatErrors, taskSettings, workRoles, workRolesErrors } from "../kit/render.mjs";
import { isMain } from "../kit/main-module.mjs";

const here = dirname(fileURLToPath(import.meta.url));

export const TEMPLATES = [
  "run.sh",
  "backup.sh",
  "restore-test.sh",
  "rc-deploy.sh",
  "rc-clear.sh",
  "rc-snapshot.sh",
  "build-pdftext.sh",
  // the ports the server's Colima VM forwards to the Mac; only a comment holds a token
  "lima-override.yaml",
  "io.recursica.recursicachat.plist",
  "io.recursica.recursicachat-colima.plist",
  "io.recursica.recursicachat-backup.plist",
  "io.recursica.recursicachat-restore-test.plist",
  // the stack's own files: site.json and the workspace
  "stack-backup.sh",
  "stack-restore-test.sh",
  "io.recursica.stack-backup.plist",
  "io.recursica.stack-restore-test.plist",
];
// The template of save and reset, which only a demo environment's own server gets (demoServer).
export const DEMO_TEMPLATES = ["rc-snapshot.sh"];
/**
 * Password sign-in on the server (CIRCLECHAT_PASSWORD_SIGNIN): "members" on a trial's server only,
 * where each guest is a member made through the admin API with a generated password, and no one
 * signs up. "off" on every other server: everyone signs in with Google (kit/render.mjs trial).
 */
export const passwordSignin = (site) => (site?.site?.kind === "trial" ? "members" : "off");
/** A demo environment's own server: a named server (recursicachat.instance) of a demo stack. */
export const demoServer = (site) => Boolean(rcInstance(site?.recursicachat).name) && site?.site?.kind === "demo";
// rc-clear's command, which deletes the server's work, and its database work, which rc-snapshot.sh uses too.
export const CLEAR_TEMPLATES = ["rc-clear.sh"];
/**
 * A server rc-clear may empty: the cluster's own (site.kind internal, or none) or a demo's, never
 * sealed and never set to archive only. Any other kind, a client's above all, never gets it.
 */
export const clearServer = (site) =>
  ["internal", "demo"].includes(site?.site?.kind ?? "internal") && site?.site?.sealed !== true && site?.recursicachat?.archive_only !== true;
// The templates of the backup jobs, which a server with recursicachat.backups false leaves out.
export const BACKUP_TEMPLATES = ["backup.sh", "restore-test.sh", "io.recursica.recursicachat-backup.plist", "io.recursica.recursicachat-restore-test.plist", "stack-backup.sh", "stack-restore-test.sh", "io.recursica.stack-backup.plist", "io.recursica.stack-restore-test.plist"];
// Copied as they are: the kit's own Colima service script and rc-clear's database work.
export const COPIED = {
  "colima-service.sh": join(here, "..", "kit", "colima-service.sh"),
  "rc-clear.mjs": join(here, "rc-clear.mjs"),
};

const PATH = /^\/[A-Za-z0-9._/-]+$/;
const SHAPES = {
  GOOGLE_CLIENT_ID: [/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/, "recursicachat.google_client_id must be a Google client ID, such as 123-abc.apps.googleusercontent.com"],
  GOOGLE_DOMAIN: [/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "recursicachat.google_domain must be the domain people sign in with, such as example.com"],
  PUBLIC_URL: [/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?$/, "recursicachat.public_url must be the https address people open the app at, such as https://chat.example.ts.net"],
  OWNER_HOME: [PATH, "the owner's home folder must be an absolute path"],
  KIT: [PATH, "the kit's folder must be an absolute path"],
  CC_DIR: [PATH, "the stack's folder must be an absolute path"],
  WS: [PATH, "the agents' workspace must be an absolute path"],
  AGENT_DMS: [/^(on|off)$/, "recursicachat.agent_direct_messages must be true or false"],
  WORK_ROLES: [/^(on|off)$/, "recursicachat.work_roles must be an object or left out"],
  APP_TICKETS: [/^(on|off)$/, "recursicachat.app_tickets must be a list or left out"],
  ARCHIVE_ONLY: [/^[01]$/, "recursicachat.archive_only must be true or false"],
  // run.sh holds the label in single quotes; empty is the label left out
  ENVIRONMENT_LABEL: [new RegExp(`^$|${RC_ENVIRONMENT_LABEL.source}`), "recursicachat.environment_label must be 1 to 40 letters, digits, spaces and . - & ( ) _, with no space first or last"],
  BUILD_NODE: [PATH, "recursicachat.node must be root's Node 24, such as /opt/node/v24.22.3/bin/node: rc-deploy's build account builds the server with it"],
  // rc-snapshot.sh holds the kind in double quotes, and saves and resets only for demo
  SITE_KIND: [/^[a-z]{1,16}$/, "site.kind must be internal, client, demo or trial"],
  PASSWORD_SIGNIN: [/^(members|off)$/, "password sign-in must be members or off"],
  SEALED: [/^[01]$/, "site.sealed must be true or false"],
};

/**
 * rc-clear's and rc-snapshot's programs, from recursicachat.services:
 * "<name>:<launchd job>:<account>:<state folder>:<Kev label folder>" for each entry with a "job",
 * with a space between two. A folder the entry leaves out is empty. An entry with no "job" is left
 * out: neither command can stop a program whose job it does not know. The kit's site check
 * (kit/render.mjs) holds each setting's shape.
 */
export function programs(site) {
  const rc = site?.recursicachat ?? {};
  // The whole site: a service's gateway block names site.json's routes and needs its gateway port.
  const errs = rcServiceErrors(rc, site ?? {});
  if (errs.length) return { value: "", errs };
  const value = (rc.services ?? [])
    .filter((s) => s.job !== undefined)
    .map((s) => `${s.name}:${s.job}:${s.account}:${s.state ?? ""}:${s.kev_labels ?? ""}`)
    .join(" ");
  // The value lands inside double quotes in a root script.
  if (!/^[A-Za-z0-9._/: -]*$/.test(value)) return { value: "", errs: ["recursicachat.services: a name, job, account, state or kev_labels holds a character rc-clear.sh does not take"] };
  return { value, errs: [] };
}

/** The token values, or the list of what is wrong. */
export function values(site, { ownerHome, kit, ccDir, ws }) {
  const rc = site?.recursicachat ?? {};
  const v = {
    GOOGLE_CLIENT_ID: rc.google_client_id,
    GOOGLE_DOMAIN: rc.google_domain,
    PUBLIC_URL: typeof rc.public_url === "string" ? rc.public_url.replace(/\/+$/, "") : rc.public_url,
    // direct messages to agents: off only for false; anything but a boolean fails the shape
    AGENT_DMS: rc.agent_direct_messages === undefined || rc.agent_direct_messages === true ? "on" : rc.agent_direct_messages === false ? "off" : "",
    // the work roles: on when site.json sets the block, whose shape the check below holds
    WORK_ROLES: rc.work_roles === undefined ? "off" : "on",
    // the internal apps' tickets: on when site.json sets the list, whose shape the check below holds
    APP_TICKETS: rc.app_tickets === undefined ? "off" : "on",
    // archive only: on only for true; anything but a boolean fails the shape
    ARCHIVE_ONLY: rc.archive_only === true ? "1" : rc.archive_only === undefined || rc.archive_only === false ? "0" : "",
    // the label in the browser tab: empty when left out; an empty string or anything but a string
    // fails the shape
    ENVIRONMENT_LABEL: rc.environment_label === undefined ? "" : rc.environment_label === "" ? undefined : rc.environment_label,
    OWNER_HOME: ownerHome,
    KIT: kit,
    CC_DIR: ccDir,
    WS: ws,
    BUILD_NODE: rc.node,
    SITE_KIND: site?.site?.kind ?? "internal",
    PASSWORD_SIGNIN: passwordSignin(site),
    // sealed: on only for true; anything but a boolean fails the shape
    SEALED: site?.site?.sealed === true ? "1" : site?.site?.sealed === undefined || site?.site?.sealed === false ? "0" : "",
  };
  // The site check holds the instance's settings: a bad one stops the render before any name is made.
  const errs = recursicachatErrors(site ?? {}).filter((e) => /^recursicachat\.(instance|backups|gateway_listener_port|url)\b/.test(e));
  if (errs.length) return { values: v, errs };
  const i = rcInstance(rc);
  Object.assign(v, {
    GATEWAY_PORT: String(i.gatewayListenerPort),
    RC_BASE: i.base, RC_ETC: i.etc, RC_LOG: i.log, RC_ACCOUNT: i.account, RC_LABEL: i.label, RC_PROFILE: i.profile,
    RC_PORT: String(rcPort(rc)), RC_SUFFIX: i.suffix, RC_BUILD_ACCOUNT: i.buildAccount, RC_BUILD_HOME: i.buildHome,
  });
  for (const [k, [shape, msg]] of Object.entries(SHAPES)) if (typeof v[k] !== "string" || !shape.test(v[k])) errs.push(msg);
  // The stall lands in task-settings.json, which the server refuses whole when a value is wrong.
  const stall = site?.site?.cloud_models?.stall_minutes;
  if (stall !== undefined && !(Number.isInteger(stall) && stall >= 1 && stall <= 1440)) errs.push("site.cloud_models.stall_minutes must be a whole number of minutes from 1 to 1440");
  const p = programs(site);
  v.PROGRAMS = p.value;
  errs.push(...p.errs);
  // The work roles land in work-roles.json, which the server turns off whole when a value is wrong.
  errs.push(...workRolesErrors(rc));
  // The apps land in app-tickets.json, which the server turns off whole when a value is wrong.
  errs.push(...appTicketsErrors(rc));
  return { values: v, errs };
}

/** One template with its tokens filled. Throws on a token with no value. */
export function fill(text, v) {
  const out = text.replace(/@([A-Z_]+)@/g, (m, k) => {
    if (!(k in v)) throw new Error(`no value for ${m}`);
    return v[k];
  });
  return out;
}

// A template's installed name: a launchd job's file is named by its label, which carries the instance.
export const outName = (name, v) => name.replace(/^io\.recursica\.recursicachat(?=[-.])/, v.RC_LABEL);

export function render(site, dirs) {
  const { values: v, errs } = values(site, dirs);
  if (errs.length) throw new Error(errs.join("\n"));
  const files = {};
  const backups = rcInstance(site?.recursicachat).backups;
  for (const name of TEMPLATES) {
    if (!backups && BACKUP_TEMPLATES.includes(name)) continue;
    if (!demoServer(site) && DEMO_TEMPLATES.includes(name)) continue;
    if (!clearServer(site) && CLEAR_TEMPLATES.includes(name)) continue;
    files[outName(name, v)] = fill(readFileSync(join(here, name), "utf8"), v);
  }
  // install.sh reads the server's names from here, with bash's source: each value has a checked shape.
  files["instance.env"] = ["RC_BASE", "RC_ETC", "RC_LOG", "RC_ACCOUNT", "RC_LABEL", "RC_PROFILE", "RC_SUFFIX", "RC_BUILD_ACCOUNT", "RC_BUILD_HOME"].map((k) => `${k}=${v[k]}`).join("\n") + "\n";
  for (const [name, from] of Object.entries(COPIED)) {
    // rc-clear's database work goes only where rc-clear or rc-snapshot runs.
    if (name === "rc-clear.mjs" && !clearServer(site) && !demoServer(site)) continue;
    files[name] = readFileSync(from, "utf8");
  }
  files["task-settings.json"] = JSON.stringify(taskSettings(site), null, 2) + "\n";
  const roles = workRoles(site);
  if (roles) files["work-roles.json"] = JSON.stringify(roles, null, 2) + "\n";
  // One line: run.sh hands the file's text to the server as CIRCLECHAT_APP_TICKETS.
  const apps = appTickets(site);
  if (apps) files["app-tickets.json"] = JSON.stringify(apps) + "\n";
  return files;
}

if (isMain(import.meta.url)) {
  const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  try {
    const site = JSON.parse(readFileSync(arg("--site"), "utf8"));
    const files = render(site, { ownerHome: arg("--owner-home"), kit: arg("--kit"), ccDir: arg("--cc-dir"), ws: arg("--ws") });
    const out = arg("--out");
    mkdirSync(out, { recursive: true, mode: 0o700 });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text, { mode: 0o600 });
  } catch (e) {
    console.error(`render.mjs: ${e.message}`);
    process.exit(1);
  }
}
