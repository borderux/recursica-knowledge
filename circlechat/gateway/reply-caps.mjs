// The cap on a reply's length, for each route to a cluster model. Ollama goes on generating after a
// caller hangs up, so a cap must travel with each request: the gateway sets max_tokens, which LiteLLM
// passes to Ollama as num_predict, on /api/chat (ollama_chat) and on /v1 (hosted_vllm) alike.
//
// site.json's reply_caps names each route's cap in tokens, such as { "judge": 11264 }. The tokens a
// model thinks count toward the cap, as Ollama counts them. Size each cap from the route's real
// replies with a margin: `node circlechat/gateway/reply-caps.mjs <spend.jsonl> <site.json>` prints
// each route's replies (count, 99th and 99.9th percentile, longest) and a cap 1.5 times the longest,
// rounded up to a whole 1024. A route without a cap gets DEFAULT_REPLY_CAP, and the config check warns.
import fs from "node:fs";

// The reply cap for a cluster route that names none, or a gateway.json an older kit wrote. Above
// every reply in the cluster's spend log to 2026-12-01 (9,896 tokens), and far below a model's
// context, so no generation runs toward the full context.
export const DEFAULT_REPLY_CAP = 16_384;
// The smallest cap the config check takes: a cap below it would cut ordinary replies.
export const MIN_REPLY_CAP = 256;
// The margin over a route's longest real reply, for a suggested cap.
export const MARGIN = 1.5;

/**
 * The body with the reply's cap: max_tokens at most `cap`, and max_completion_tokens too when the
 * caller sent it. Returns the body, and the cap the gateway set: null when the caller's own was lower.
 */
export function withReplyCap(body, cap) {
  const asked = [body.max_tokens, body.max_completion_tokens].filter((v) => Number.isInteger(v) && v > 0);
  const own = asked.length ? Math.min(...asked) : null;
  const callers = own !== null && own <= cap;
  const limit = callers ? own : cap;
  const out = { ...body, max_tokens: limit };
  if (Object.hasOwn(body, "max_completion_tokens")) out.max_completion_tokens = limit;
  return { body: out, cap: callers ? null : cap };
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * The config check's problems with site.json's reply_caps: an object of routes and whole numbers of
 * tokens, each at least MIN_REPLY_CAP and below the context of each Ollama model on the route.
 *   contextOf(backend): the model's context_length, or undefined
 */
export function replyCapErrors(site, contextOf = () => undefined) {
  const caps = site.reply_caps;
  if (caps === undefined) return [];
  if (!isObject(caps)) return [`reply_caps must be an object of routes and the tokens each route's reply may hold, such as { "judge": 11264 }`];
  const errs = [];
  for (const [route, v] of Object.entries(caps)) {
    const backends = site.routes?.[route];
    if (!Array.isArray(backends)) { errs.push(`reply_caps.${route}: ${route} is not one of site.json's routes`); continue; }
    if (!Number.isInteger(v) || v < MIN_REPLY_CAP) { errs.push(`reply_caps.${route} must be a whole number of tokens, at least ${MIN_REPLY_CAP}`); continue; }
    for (const b of backends) {
      const ctx = contextOf(b);
      if (Number.isInteger(ctx) && v >= ctx) errs.push(`reply_caps.${route}: ${v} tokens is not below ${b}'s context_length, ${ctx}: the request's prompt needs room too`);
    }
  }
  return errs;
}

/** The config check's warnings: each route to a cluster model without a cap of its own. */
export function replyCapWarnings(site, isCluster = () => true) {
  const caps = isObject(site.reply_caps) ? site.reply_caps : {};
  return Object.entries(site.routes ?? {})
    .filter(([r, bs]) => Array.isArray(bs) && bs.some(isCluster) && caps[r] === undefined)
    .map(([r]) => `route ${r} has no reply cap in reply_caps, so the gateway caps each reply at ${DEFAULT_REPLY_CAP} tokens. Size one from the route's real replies: node circlechat/gateway/reply-caps.mjs <spend.jsonl> <site.json>`);
}

/** Each route's cap for gateway.json: site.json's, else none (the gateway's default applies). */
export const routeReplyCap = (site, route) => (isObject(site.reply_caps) && Number.isInteger(site.reply_caps[route]) ? site.reply_caps[route] : undefined);

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

/** A cap MARGIN times the longest reply, rounded up to a whole 1024, and never under MIN_REPLY_CAP. */
export const suggestedCap = (longest) => Math.max(MIN_REPLY_CAP, Math.ceil((longest * MARGIN) / 1024) * 1024);

/**
 * Each route's real replies in the spend log's lines: answered (status 200) with a token count, Kev's
 * excluded. Returns { route: { n, p99, p999, longest, suggested, at_cap } }, at_cap counting replies
 * the gateway marked as stopped at a cap.
 */
export function replySizes(lines) {
  const by = new Map();
  for (const l of lines) {
    let e; try { e = typeof l === "string" ? JSON.parse(l) : l; } catch { continue; }
    if (!e || e.route === "kev" || typeof e.route !== "string") continue;
    const r = by.get(e.route) ?? { out: [], at_cap: 0 };
    if (e.at_reply_cap === true) r.at_cap++;
    if (e.status === 200 && Number.isInteger(e.output_tokens)) r.out.push(e.output_tokens);
    by.set(e.route, r);
  }
  const res = {};
  for (const [route, { out, at_cap }] of by) {
    if (!out.length) continue;
    const s = out.sort((a, b) => a - b);
    const longest = s.at(-1);
    res[route] = { n: s.length, p99: pct(s, 0.99), p999: pct(s, 0.999), longest, suggested: suggestedCap(longest), at_cap };
  }
  return res;
}

// Whether node was started with this file, compared after every link: the gateway's files are copied
// alone into its app folder, so the check is here, not in kit/main-module.mjs.
const isMain = (url) => { try { return fs.realpathSync(process.argv[1] ?? "") === fs.realpathSync(new URL(url)); } catch { return false; } };
if (isMain(import.meta.url)) {
  const [log, sitePath] = process.argv.slice(2);
  if (!log) { console.error("usage: node circlechat/gateway/reply-caps.mjs <spend.jsonl> [site.json]"); process.exit(2); }
  const sizes = replySizes(fs.readFileSync(log, "utf8").split("\n").filter(Boolean));
  const site = sitePath ? JSON.parse(fs.readFileSync(sitePath, "utf8")) : null;
  const routes = site ? Object.keys(site.routes ?? {}) : Object.keys(sizes);
  for (const r of routes) {
    const z = sizes[r];
    const now = site ? routeReplyCap(site, r) : undefined;
    console.log(z ? `${r}: ${z.n} replies, 99% ${z.p99}, 99.9% ${z.p999}, longest ${z.longest} tokens; suggested cap ${z.suggested}${now ? `, site.json's ${now}` : ""}${z.at_cap ? `; ${z.at_cap} stopped at a cap` : ""}` : `${r}: no replies in the log`);
  }
  if (site) for (const r of Object.keys(sizes).filter((x) => !routes.includes(x))) console.log(`(${r}, not a route in site.json now: ${sizes[r].n} replies, longest ${sizes[r].longest} tokens)`);
}
