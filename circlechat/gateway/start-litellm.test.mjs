// start-litellm.py's wrap of LiteLLM's Ollama chat transform, against a stand-in litellm package:
// a cluster model's reply keeps Ollama's timings in its usage, and nothing else in the reply changes.
// When LiteLLM's code differs, LiteLLM starts as before, with one line to stderr. No LiteLLM, no network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "start-litellm.py");
// The python3 on PATH, by its full path, since each run below gets a PATH of its own.
const found = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
const python = found.status === 0 ? found.stdout.trim() : null;

// Ollama's /api/chat reply, with its timings in nanoseconds.
const OLLAMA = {
  model: "acme-model",
  message: { role: "assistant", content: "hello" },
  done: true,
  done_reason: "stop",
  total_duration: 5_000_000_000,
  load_duration: 1_234_567,
  prompt_eval_count: 26,
  prompt_eval_duration: 130_000_000,
  eval_count: 3,
  eval_duration: 270_000_000,
};

// The stand-in for LiteLLM's Ollama chat transform: it keeps the token counts, as LiteLLM's does.
const TRANSFORM = `
class Usage:
    def __init__(self, prompt_tokens, completion_tokens):
        self.prompt_tokens = prompt_tokens
        self.completion_tokens = completion_tokens
        self.total_tokens = prompt_tokens + completion_tokens

class Response:
    usage = None

class OllamaChatConfig:
    def transform_response(self, model, raw_response, model_response, logging_obj, request_data, messages,
                           optional_params, litellm_params, encoding, api_key=None, json_mode=None):
        body = raw_response.json()
        model_response.usage = Usage(body["prompt_eval_count"], body["eval_count"])
        return model_response
`;

// The stand-in for the litellm command: it runs two replies through the transform and prints them.
const COMMAND = `
import json, sys
from litellm.llms.ollama.chat.transformation import OllamaChatConfig, Response

class Raw:
    def __init__(self, body):
        self.body = body
    def json(self):
        if self.body is None:
            raise ValueError("not JSON")
        return json.loads(self.body)

def main():
    # The last argument is the Ollama reply's body when it is JSON, or --bad-body for a body that isn't.
    last = sys.argv[-1]
    body = None if last == "--bad-body" else last if last.startswith("{") else ${JSON.stringify(JSON.stringify(OLLAMA))}
    replies = []
    for _ in range(2):
        r = OllamaChatConfig().transform_response("acme-model", Raw(body),
                                                  Response(), None, {}, [], {}, {}, None)
        replies.append(vars(r.usage))
    print(json.dumps({"argv": sys.argv, "replies": replies}))
    return 0
`;

// A stand-in litellm package in a folder of its own: `transform` is transformation.py's text, and
// `command` makes it an installed package with a litellm command.
function stand_in({ transform = TRANSFORM, command = true } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "start-litellm-"));
  const pkg = path.join(d, "site", "litellm", "llms", "ollama", "chat");
  fs.mkdirSync(pkg, { recursive: true });
  for (let p = pkg; p !== path.join(d, "site"); p = path.dirname(p)) fs.writeFileSync(path.join(p, "__init__.py"), "");
  fs.writeFileSync(path.join(pkg, "transformation.py"), transform);
  if (command) {
    fs.writeFileSync(path.join(d, "site", "acme_litellm_cli.py"), COMMAND);
    const info = path.join(d, "site", "litellm-0.0.0.dist-info");
    fs.mkdirSync(info);
    fs.writeFileSync(path.join(info, "METADATA"), "Metadata-Version: 2.1\nName: litellm\nVersion: 0.0.0\n");
    fs.writeFileSync(path.join(info, "entry_points.txt"), "[console_scripts]\nlitellm = acme_litellm_cli:main\n");
  }
  // The litellm program on PATH, which the script execs when it can't run LiteLLM itself.
  fs.mkdirSync(path.join(d, "bin"));
  fs.writeFileSync(path.join(d, "bin", "litellm"), '#!/bin/sh\necho "exec litellm $*"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(d, "config.json"), JSON.stringify({ model_list: [] }));
  fs.writeFileSync(path.join(d, "secrets.env"), "");
  fs.writeFileSync(path.join(d, "master.key"), "sk-acme\n");
  return d;
}

function start(d, ...rest) {
  // -S: no site-packages, so only the stand-in is a litellm package, even where LiteLLM is installed.
  const r = spawnSync(python, ["-S", script, path.join(d, "config.json"), path.join(d, "secrets.env"), path.join(d, "master.key"), "--port", "4000", ...rest], {
    encoding: "utf8",
    env: { PATH: `${path.join(d, "bin")}:/usr/bin:/bin`, PYTHONPATH: path.join(d, "site") },
  });
  return { status: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}

test("a reply keeps Ollama's timings in its usage, and its token counts stay as LiteLLM made them", { skip: !python && "no python3" }, () => {
  const r = start(stand_in());
  assert.equal(r.err, "", "no stderr when the wrap is in place");
  assert.equal(r.status, 0);
  const { argv, replies } = JSON.parse(r.out);
  assert.deepEqual(argv.slice(0, 2), ["litellm", "--config"], "LiteLLM runs in the script's own process, with the filled config");
  assert.deepEqual(argv.slice(3), ["--port", "4000"]);
  assert.deepEqual(replies[0], {
    prompt_tokens: 26,
    completion_tokens: 3,
    total_tokens: 29,
    prompt_eval_duration: 130_000_000,
    eval_duration: 270_000_000,
    load_duration: 1_234_567,
  });
});

test("a timing that is missing, negative or not a whole number stays out of the usage", { skip: !python && "no python3" }, () => {
  const body = { ...OLLAMA, prompt_eval_duration: -1, eval_duration: 2.5, load_duration: true };
  delete body.total_duration;
  const r = start(stand_in(), JSON.stringify(body));
  assert.equal(r.err, "");
  assert.deepEqual(JSON.parse(r.out).replies[0], { prompt_tokens: 26, completion_tokens: 3, total_tokens: 29 });
  const none = { ...OLLAMA };
  for (const k of ["prompt_eval_duration", "eval_duration", "load_duration"]) delete none[k];
  assert.deepEqual(JSON.parse(start(stand_in(), JSON.stringify(none)).out).replies[0], { prompt_tokens: 26, completion_tokens: 3, total_tokens: 29 });
});

test("a reply whose body the wrap can't read comes back as LiteLLM made it, with one stderr line for every reply", { skip: !python && "no python3" }, () => {
  // The stand-in's own transform reads the body first, so this transform keeps fixed counts.
  const transform = TRANSFORM.replace('body = raw_response.json()\n        model_response.usage = Usage(body["prompt_eval_count"], body["eval_count"])', "model_response.usage = Usage(26, 3)");
  assert.notEqual(transform, TRANSFORM);
  const r = start(stand_in({ transform }), "--bad-body");
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.out).replies, [
    { prompt_tokens: 26, completion_tokens: 3, total_tokens: 29 },
    { prompt_tokens: 26, completion_tokens: 3, total_tokens: 29 },
  ]);
  assert.equal(r.err.split("\n").length, 1, "one line, not one per reply");
  assert.match(r.err, /^start-litellm: a reply's Ollama timings were not kept: ValueError/);
});

test("a LiteLLM whose Ollama transform differs starts as before, through the litellm program, with one stderr line", { skip: !python && "no python3" }, () => {
  for (const transform of ["class SomethingElse:\n    pass\n", "class OllamaChatConfig:\n    def transform_response(self, model, response):\n        return response\n"]) {
    const r = start(stand_in({ transform }));
    assert.equal(r.status, 0);
    assert.match(r.out, /^exec litellm --config \S+ --port 4000$/);
    assert.equal(r.err.split("\n").length, 1);
    assert.match(r.err, /^start-litellm: replies carry no Ollama timings: /);
  }
});

test("without a litellm command to load, the script execs the litellm program", { skip: !python && "no python3" }, () => {
  const r = start(stand_in({ command: false }));
  assert.equal(r.status, 0);
  assert.match(r.out, /^exec litellm --config \S+ --port 4000$/);
  assert.match(r.err, /^start-litellm: replies carry no Ollama timings: no litellm command to load/);
});
