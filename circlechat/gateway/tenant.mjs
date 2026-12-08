#!/usr/bin/env node
// A client or demo stack's model gateway under an account of its own (kit/render.mjs ownGateway and
// tenantGateway): what install-tenant.sh installs, under the gateway's own account, in the gateway's
// own Colima VM. Two kinds of stack get one: a sealed stack (site.sealed), and a client or demo stack
// that sets site.gateway_local_port. install-tenant.sh runs this file as root, with a Node only root
// can change. gateway/sealed.mjs is the same render for a sealed stack only.
//
//   node tenant.mjs --site <site.json> --out <dir>
//
// It checks site.json as setup-host.sh does (kit/render.mjs validate and placeStack, against the
// cluster's site.json in CLUSTER_SITE when it is set), refuses the cluster's own stack and a client or
// demo stack without site.gateway_local_port, and writes:
//   litellm.yaml           LiteLLM's settings, from the kit's own render: no message in its logs
//   gateway.json           the router's settings, from the kit's own render: log "counts"
//   gateway.env            the names and values install-tenant.sh reads as checked text
//   <label>-colima.plist   the VM's launchd job, from io.recursica.gateway-colima.plist
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { placeStack, render as renderKit, sealed, tenantGateway, validate, warnings } from "../kit/render.mjs";
import { isMain } from "../kit/main-module.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// The images, pinned by digest at the first install as the kit's pin_image does (install-tenant.sh
// keeps the digests in <folder>/images.lock), so a tag that moves changes nothing.
export const IMAGES = { litellm: "ghcr.io/berriai/litellm:main-stable", node: "node:22-alpine" };
// The VM's size: cores, and memory and disk in GiB.
export const VM = { cpu: 2, memory: 4, disk: 30 };
export const TEMPLATE = "io.recursica.gateway-colima.plist";

/** What stops the install, as a list: the stack's kind, and the kit's own site check. */
export function tenantSiteErrors(given, { cluster } = {}) {
  const t = given?.site ?? {};
  if (typeof t.tenant !== "string" || !t.tenant) return ["site.json is not a client or demo stack's (no site.tenant). install-tenant.sh installs only a client or demo stack's gateway; setup-host.sh runs the cluster's own stack's"];
  // A sealed stack's own check names the port too (kit/render.mjs sealedErrors).
  const port = !sealed(given) && t.gateway_local_port === undefined ? ["site.gateway_local_port must be set: the stack's gateway listens there, on 127.0.0.1 only (gateway/install-tenant.sh)"] : [];
  return [...port, ...validate(given, { cluster }), ...placeStack(given).errs];
}

/** The token values and the env file's lines, for a site.json that passes tenantSiteErrors. */
export function values(site, gateway) {
  const n = tenantGateway(site);
  return {
    GW_TENANT: n.tenant,
    GW_SUFFIX: `-${n.tenant}`,
    GW_BASE: n.base,
    GW_HOME: n.home,
    GW_STATE: n.state,
    GW_LOGS: n.logs,
    GW_APP: n.app,
    GW_ACCOUNT: n.account,
    GW_LABEL: n.label,
    GW_PROFILE: n.profile,
    GW_PORT: String(n.port),
    GW_CPU: String(VM.cpu),
    GW_MEMORY: String(VM.memory),
    GW_DISK: String(VM.disk),
    GW_LITELLM_IMAGE: IMAGES.litellm,
    GW_NODE_IMAGE: IMAGES.node,
    GW_SEALED: sealed(site) ? "yes" : "no",
    // yes: a program's gateway block lists Kev's computers (gateway.kev), so install-tenant.sh puts
    // Kev-engine's key in the state folder (gateway/router.mjs KEV_KEY_FILE).
    GW_KEV: Object.values(gateway?.agents ?? {}).some((a) => Array.isArray(a?.kev) && a.kev.length) ? "yes" : "no",
  };
}

export function fill(text, v) {
  return text.replace(/@([A-Z_]+)@/g, (m, k) => {
    if (!(k in v)) throw new Error(`no value for ${m}`);
    return v[k];
  });
}

/** The files, by name. Throws with every problem when the site doesn't pass. */
export function render(given, { cluster } = {}) {
  const errs = tenantSiteErrors(given, { cluster });
  if (errs.length) throw new Error(errs.join("\n"));
  const placed = placeStack(given);
  const r = renderKit(placed.site);
  // Names come from the given site.json: placeStack changes only the models.
  const v = values(given, r.gateway);
  return {
    notes: [...placed.notes, ...warnings(given).map((w) => `Warning: ${w}`)],
    files: {
      "litellm.yaml": JSON.stringify(r.litellm, null, 2) + "\n",
      "gateway.json": JSON.stringify(r.gateway, null, 2) + "\n",
      // install-tenant.sh reads this as text, line by line: each value has a checked shape.
      "gateway.env": Object.entries(v).map(([k, x]) => `${k}=${x}`).join("\n") + "\n",
      [`${v.GW_LABEL}-colima.plist`]: fill(fs.readFileSync(path.join(here, TEMPLATE), "utf8"), v),
    },
  };
}

/** The command line, for tenant.mjs and sealed.mjs: --site and --out, and the render to use. */
export function main(name, renderFiles) {
  const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  try {
    const site = arg("--site"), out = arg("--out");
    if (!site || !out) throw new Error(`usage: ${name} --site <site.json> --out <dir>`);
    const cluster = process.env.CLUSTER_SITE && fs.existsSync(process.env.CLUSTER_SITE) ? JSON.parse(fs.readFileSync(process.env.CLUSTER_SITE, "utf8")) : undefined;
    const { notes, files } = renderFiles(JSON.parse(fs.readFileSync(site, "utf8")), { cluster });
    for (const note of notes) console.log(note);
    fs.mkdirSync(out, { recursive: true, mode: 0o700 });
    for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(out, file), text, { mode: 0o600 });
  } catch (e) {
    console.error(`gateway/${name}: ${e.message.split("\n").join("\n  - ")}`);
    process.exit(1);
  }
}

if (isMain(import.meta.url)) main("tenant.mjs", render);
