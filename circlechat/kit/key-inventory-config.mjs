// The config check for site.json's key_inventory block: the GitHub Apps of programs outside the kit,
// the read-only deploy keys and the fine-grained tokens, which the morning summary's key and app inventory lists
// (cluster/key-inventory.mjs). This file imports nothing from render.mjs, which calls the check.
import path from "node:path";

const NAME = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,33}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ACCOUNT = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/;
const MODE = /^0?[0-7]{3}$/;
const PERMISSION = /^[a-z_]{1,40}$/;
const TOKEN_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/;
const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;

const isDay = (s) => typeof s === "string" && DAY_TEXT.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** The config check's problems with key_inventory. */
export function validateKeyInventory(site) {
  const inv = site.key_inventory;
  if (inv === undefined) return [];
  if (!inv || typeof inv !== "object" || Array.isArray(inv)) return ["key_inventory must hold github_apps, deploy_keys, tokens or a mix of them"];
  const errs = [];
  for (const k of Object.keys(inv)) if (!["github_apps", "deploy_keys", "tokens"].includes(k)) errs.push(`key_inventory.${k}: key_inventory takes only github_apps, deploy_keys and tokens`);
  const fileErrs = (x, at, what) => {
    if (typeof x.owner !== "string" || !ACCOUNT.test(x.owner)) errs.push(`${at}.owner must be the account that owns ${what}, such as "root"`);
    if (typeof x.mode !== "string" || !MODE.test(x.mode)) errs.push(`${at}.mode must be ${what}'s mode as a string, such as "0400"`);
    else if (parseInt(x.mode, 8) & 0o077) errs.push(`${at}.mode: ${what} must be readable by its owner only, such as "0400" or "0600"`);
  };
  const apps = inv.github_apps ?? [];
  if (!Array.isArray(apps)) errs.push("key_inventory.github_apps must be a list of apps");
  else {
    const kitSlugs = new Set([...Object.values(site.github_apps ?? {}), site.data?.github_app].filter(Boolean).map((a) => a.slug));
    const seen = new Set();
    apps.forEach((a, i) => {
      const at = `key_inventory.github_apps[${i}]`;
      if (!a || typeof a !== "object" || Array.isArray(a)) { errs.push(`${at} must be an object`); return; }
      for (const k of Object.keys(a)) if (!["name", "slug", "app_id", "installation_id", "repos", "permissions", "key", "owner", "mode"].includes(k)) errs.push(`${at}.${k}: an app takes only name, slug, app_id, installation_id, repos, permissions, key, owner and mode`);
      if (!NAME.test(a.name ?? "")) errs.push(`${at}.name must be a short name, such as "reader"`);
      else if (seen.has(a.name)) errs.push(`${at}.name: "${a.name}" is listed twice`);
      seen.add(a.name);
      if (!SLUG.test(a.slug ?? "")) errs.push(`${at}.slug must be the app's slug, the app's name in its GitHub address`);
      else if (kitSlugs.has(a.slug)) errs.push(`${at}.slug: ${a.slug} is one of the kit's apps, which the inventory lists from github_apps and data.github_app`);
      for (const k of ["app_id", "installation_id"]) if (!Number.isInteger(a[k]) || a[k] < 1) errs.push(`${at}.${k} must be the app's number from GitHub`);
      if (!Array.isArray(a.repos) || !a.repos.length || !a.repos.every((r) => typeof r === "string" && REPO.test(r))) errs.push(`${at}.repos must list the repos the app should reach, as owner/name`);
      if (a.permissions !== undefined) {
        if (!a.permissions || typeof a.permissions !== "object" || Array.isArray(a.permissions)) errs.push(`${at}.permissions must name each permission, such as { "contents": "read" }`);
        else for (const [k, v] of Object.entries(a.permissions)) if (!PERMISSION.test(k) || !["read", "write"].includes(v)) errs.push(`${at}.permissions.${k} must be "read" or "write"`);
      }
      if (typeof a.key !== "string" || !path.isAbsolute(a.key) || !a.key.endsWith(".pem")) errs.push(`${at}.key must be the full path of the app's .pem key file`);
      fileErrs(a, at, "the key file");
    });
  }
  const deployKeys = inv.deploy_keys ?? [];
  if (!Array.isArray(deployKeys)) errs.push("key_inventory.deploy_keys must be a list of deploy keys");
  else {
    const seen = new Set();
    const files = new Set();
    deployKeys.forEach((d, i) => {
      const at = `key_inventory.deploy_keys[${i}]`;
      if (!d || typeof d !== "object" || Array.isArray(d)) { errs.push(`${at} must be an object`); return; }
      for (const k of Object.keys(d)) if (!["name", "repo", "key", "owner", "mode"].includes(k)) errs.push(`${at}.${k}: a deploy key takes only name, repo, key, owner and mode`);
      if (!NAME.test(d.name ?? "")) errs.push(`${at}.name must be a short name, such as "harness-deploy"`);
      else if (seen.has(d.name)) errs.push(`${at}.name: "${d.name}" is listed twice`);
      seen.add(d.name);
      if (typeof d.repo !== "string" || !REPO.test(d.repo)) errs.push(`${at}.repo must be the one repo that holds the deploy key, as owner/name`);
      if (typeof d.key !== "string" || !path.isAbsolute(d.key) || d.key.endsWith(".pub")) errs.push(`${at}.key must be the full path of the private key file, with its .pub beside it`);
      else if (files.has(d.key)) errs.push(`${at}.key: ${d.key} is listed twice`);
      else files.add(d.key);
      fileErrs(d, at, "the key file");
    });
  }
  const tokens = inv.tokens ?? [];
  if (!Array.isArray(tokens)) errs.push("key_inventory.tokens must be a list of tokens");
  else {
    const seen = new Set();
    tokens.forEach((t, i) => {
      const at = `key_inventory.tokens[${i}]`;
      if (!t || typeof t !== "object" || Array.isArray(t)) { errs.push(`${at} must be an object`); return; }
      for (const k of Object.keys(t)) if (!["name", "expires", "used_by", "file", "owner", "mode"].includes(k)) errs.push(`${at}.${k}: a token takes only name, expires, used_by, file, owner and mode`);
      if (typeof t.name !== "string" || !TOKEN_NAME.test(t.name)) errs.push(`${at}.name must be the token's name on GitHub`);
      else if (seen.has(t.name)) errs.push(`${at}.name: "${t.name}" is listed twice`);
      seen.add(t.name);
      if (t.expires !== null && !isDay(t.expires)) errs.push(`${at}.expires must be the token's expiry date as YYYY-MM-DD, or null for a token with no expiry date`);
      if (typeof t.used_by !== "string" || !t.used_by.trim() || t.used_by.length > 100) errs.push(`${at}.used_by must say what uses the token, in at most 100 characters`);
      if (t.file !== undefined) {
        if (typeof t.file !== "string" || !path.isAbsolute(t.file)) errs.push(`${at}.file must be the full path of the file that holds the token`);
        fileErrs(t, at, "the token file");
      } else if (t.owner !== undefined || t.mode !== undefined) errs.push(`${at}: owner and mode are for the token's file, and the entry names no file`);
    });
  }
  return errs;
}
