import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { config } from "./config.mjs";

// This test sends through the real SDK, since what it checks is what the SDK puts on the wire. A
// clone without the QA decision model's packages skips it. CI installs them, so in CI a missing package fails.
const installed = fs.existsSync(new URL("../node_modules/@typesafe-ai/sdk", import.meta.url));
const skip = !installed && !process.env.CI && "run npm ci in tools/quick-qa-analyst-kev first";

test("a request of 1 KiB or more reaches the engine uncompressed", { skip }, async () => {
  const { breaksHere, createEngine } = await import("./engine.mjs");
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    seen.push({ encoding: req.headers["content-encoding"], raw: Buffer.concat(chunks) });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ model: "stand-in", answers: { q: { type: "noul", noul: 0.25 } }, usage: { input_tokens: 1, output_tokens: 1 } }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const before = { ...config };
  try {
    Object.assign(config, { engineUrls: [`http://127.0.0.1:${server.address().port}`], engineKey: "local", mock: false, cachePath: "" });
    const state = { code: { file: "src/a.tsx", text: "<Table />\n".repeat(400) } };
    const answers = await createEngine().nouls(state, { q: breaksHere("Every table has a caption.") });

    assert.deepEqual(answers, { q: 0.25 });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].encoding, undefined, "no content-encoding header");
    assert.ok(seen[0].raw.length >= 1024, `the body is ${seen[0].raw.length} bytes, under the size the SDK compresses from`);
    assert.deepEqual(JSON.parse(seen[0].raw.toString("utf8")).state, state, "the body is plain JSON");
  } finally {
    Object.assign(config, before);
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
