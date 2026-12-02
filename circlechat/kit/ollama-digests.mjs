// The pinned models' digests, checked on their Ollama servers before the gateway starts.
// `node kit/ollama-digests.mjs <site.json>` asks each Ollama server with a pinned model (a model with
// "digest" in site.json, kit/ollama.mjs) for its models, at /api/tags, and prints one line for each
// pinned model. It exits 1 when a server doesn't answer, or a pinned model is missing or has another
// digest, so setup-host.sh stops before the gateway routes a request to other weights. It never
// pulls or deletes a model: a model is pulled by hand, `ollama pull <model>`, and its digest then
// read with `ollama list` (the first 12 digits) or from /api/tags.
//
// The control computer's server is asked at 127.0.0.1, and a helper computer's at its address.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { digestMismatches } from "./ollama.mjs";

/** Each Ollama server with a pinned model: { where, url, models }. */
export function pinnedServers(site) {
  const out = [];
  for (const n of site.nodes ?? []) {
    for (const sv of n.servers ?? []) {
      if (sv.kind !== "ollama") continue;
      const models = (sv.models ?? []).filter((m) => m.digest !== undefined);
      if (!models.length) continue;
      const host = n.control || n.address === "host.docker.internal" || !n.address ? "127.0.0.1" : n.address;
      out.push({ where: `${n.name}/${sv.id}`, url: `http://${host}:${sv.port ?? 11434}/api/tags`, models });
    }
  }
  return out;
}

/** The lines to print, and whether every pin holds. `ask(url)` returns the /api/tags answer's JSON. */
export async function checkDigests(site, ask) {
  const lines = [];
  let ok = true;
  for (const s of pinnedServers(site)) {
    let tags;
    try {
      tags = (await ask(s.url)).models ?? [];
    } catch (e) {
      ok = false;
      lines.push(`${s.where}: the server doesn't answer at ${s.url} (${e.message}), so its pinned models can't be checked.`);
      continue;
    }
    const bad = new Map(digestMismatches(s.models, tags).map((x) => [x.model, x]));
    for (const m of s.models) {
      const x = bad.get(m.model);
      if (!x) lines.push(`${s.where}: ${m.model} is at its pinned digest ${m.digest.slice(0, 19)}.`);
      else if (x.have === null) { ok = false; lines.push(`${s.where}: ${m.model} isn't on the server. Pull it with: ollama pull ${m.model}, and check that its digest is ${m.digest}.`); }
      else { ok = false; lines.push(`${s.where}: ${m.model} is at sha256:${x.have}, and site.json pins ${m.digest}. Pull the pinned weights, or change the pin in a site.json change.`); }
    }
  }
  return { ok, lines };
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = process.argv[2];
  if (!file) { console.error("usage: node kit/ollama-digests.mjs <site.json>"); process.exit(2); }
  const { ok, lines } = await checkDigests(JSON.parse(fs.readFileSync(file, "utf8")), fetchJson);
  for (const l of lines) console.log(l);
  process.exit(ok ? 0 : 1);
}
