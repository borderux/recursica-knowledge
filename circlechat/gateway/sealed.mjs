#!/usr/bin/env node
// A sealed stack's model gateway (kit/render.mjs sealed and sealedGateway): what install-sealed.sh
// installs, under the gateway's own account, in the gateway's own Colima VM. install-sealed.sh runs
// this file as root, with a Node only root can change.
//
//   node sealed.mjs --site <site.json> --out <dir>
//
// It checks site.json as setup-host.sh does (kit/render.mjs validate and placeStack, against the
// cluster's site.json in CLUSTER_SITE when it is set), refuses a stack that is not sealed, and writes:
//   litellm.yaml           LiteLLM's settings, from the kit's own render: no message in its logs
//   gateway.json           the router's settings, from the kit's own render: log "counts"
//   gateway.env            the names and values install-sealed.sh reads as checked text
//   <label>-colima.plist   the VM's launchd job, from io.recursica.gateway-colima.plist
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { placeStack, render as renderKit, sealed, sealedGateway, validate, warnings } from "../kit/render.mjs";
import { isMain } from "../kit/main-module.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// The images, pinned by digest at the first install as the kit's pin_image does (install-sealed.sh
// keeps the digests in <folder>/images.lock), so a tag that moves changes nothing.
export const IMAGES = { litellm: "ghcr.io/berriai/litellm:main-stable", node: "node:22-alpine" };
// The VM's size: cores, and memory and disk in GiB.
export const VM = { cpu: 2, memory: 4, disk: 30 };
export const TEMPLATE = "io.recursica.gateway-colima.plist";

/** What stops the install, as a list: the kit's own site check, and a stack that is not sealed. */
export function sealedSiteErrors(given, { cluster } = {}) {
  if (!sealed(given)) return ["site.json is not a sealed stack's (site.sealed is not true). install-sealed.sh installs only a sealed stack's gateway; setup-host.sh runs every other stack's"];
  return [...validate(given, { cluster }), ...placeStack(given).errs];
}

/** The token values and the env file's lines, for a site.json that passes sealedSiteErrors. */
export function values(site) {
  const n = sealedGateway(site);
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
  const errs = sealedSiteErrors(given, { cluster });
  if (errs.length) throw new Error(errs.join("\n"));
  const placed = placeStack(given);
  const r = renderKit(placed.site);
  // Names come from the given site.json: placeStack changes only the models.
  const v = values(given);
  return {
    notes: [...placed.notes, ...warnings(given).map((w) => `Warning: ${w}`)],
    files: {
      "litellm.yaml": JSON.stringify(r.litellm, null, 2) + "\n",
      "gateway.json": JSON.stringify(r.gateway, null, 2) + "\n",
      // install-sealed.sh reads this as text, line by line: each value has a checked shape.
      "gateway.env": Object.entries(v).map(([k, x]) => `${k}=${x}`).join("\n") + "\n",
      [`${v.GW_LABEL}-colima.plist`]: fill(fs.readFileSync(path.join(here, TEMPLATE), "utf8"), v),
    },
  };
}

if (isMain(import.meta.url)) {
  const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  try {
    const site = arg("--site"), out = arg("--out");
    if (!site || !out) throw new Error("usage: sealed.mjs --site <site.json> --out <dir>");
    const cluster = process.env.CLUSTER_SITE && fs.existsSync(process.env.CLUSTER_SITE) ? JSON.parse(fs.readFileSync(process.env.CLUSTER_SITE, "utf8")) : undefined;
    const { notes, files } = render(JSON.parse(fs.readFileSync(site, "utf8")), { cluster });
    for (const note of notes) console.log(note);
    fs.mkdirSync(out, { recursive: true, mode: 0o700 });
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(out, name), text, { mode: 0o600 });
  } catch (e) {
    console.error(`gateway/sealed.mjs: ${e.message.split("\n").join("\n  - ")}`);
    process.exit(1);
  }
}
