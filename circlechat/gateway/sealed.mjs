#!/usr/bin/env node
// A sealed stack's model gateway (kit/render.mjs sealed and sealedGateway): gateway/tenant.mjs's
// render, for a sealed stack only. install-sealed.sh runs this file as root, with a Node only root
// can change.
//
//   node sealed.mjs --site <site.json> --out <dir>
//
// It refuses a stack that is not sealed, then checks and writes as tenant.mjs does: litellm.yaml,
// gateway.json, gateway.env and <label>-colima.plist.
import { IMAGES, TEMPLATE, VM, fill, main, render as renderTenant, tenantSiteErrors, values } from "./tenant.mjs";
import { sealed } from "../kit/render.mjs";
import { isMain } from "../kit/main-module.mjs";

export { IMAGES, TEMPLATE, VM, fill, values };

/** What stops the install, as a list: a stack that is not sealed, and the kit's own site check. */
export function sealedSiteErrors(given, { cluster } = {}) {
  if (!sealed(given)) return ["site.json is not a sealed stack's (site.sealed is not true). install-sealed.sh installs only a sealed stack's gateway; install-tenant.sh installs another client or demo stack's, and setup-host.sh runs the cluster's own stack's"];
  return tenantSiteErrors(given, { cluster });
}

/** The files, by name. Throws with every problem when the site doesn't pass. */
export function render(given, { cluster } = {}) {
  const errs = sealedSiteErrors(given, { cluster });
  if (errs.length) throw new Error(errs.join("\n"));
  return renderTenant(given, { cluster });
}

if (isMain(import.meta.url)) main("sealed.mjs", render);
