/**
 * What the built agent artifacts have to be true of, checked against the files on disk.
 *
 * These assert properties of the committed output rather than of the composer, because the
 * output is what gets installed. `npm run agents:build:check` already reports drift between
 * source and artifact; this covers the things that are still wrong when there is no drift.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const agentsDir = path.join(repoRoot, "agents");
const artifactDir = path.join(repoRoot, "portable", "claude-code", "agents");

const frontmatter = (file) => {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(fs.readFileSync(file, "utf8"));
  assert.ok(m, `${path.relative(repoRoot, file)} has no front matter`);
  return Object.fromEntries(
    m[1]
      .split("\n")
      .map((l) => /^([a-z_]+):\s*(.*)$/.exec(l))
      .filter(Boolean)
      .map((kv) => [kv[1], kv[2]]),
  );
};

const toolsOf = (file) =>
  (frontmatter(file).tools ?? "").split(/,\s*/).filter(Boolean);

// Each agent by its handle, the `name` in its SKILL.md's front matter, with its folder. A folder
// carries the agent's role, such as agents/research-analyst-claire/ for claire (agents/NAMES.md),
// and every artifact is named by the handle.
const FOLDERS = new Map(
  fs
    .readdirSync(agentsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => [frontmatter(path.join(agentsDir, d.name, "SKILL.md")).name, d.name]),
);
const agentNames = [...FOLDERS.keys()];
/** An agent's folder, by its handle. */
const agentDir = (name) => {
  assert.ok(FOLDERS.has(name), `no agent named ${name} in agents/`);
  return path.join(agentsDir, FOLDERS.get(name));
};

/** A subagent's ID: the `id:` line in its SKILL.md's front matter, or its folder's name. */
const subId = (dir) =>
  fs.readFileSync(path.join(dir, "SKILL.md"), "utf8").match(/^---\n([\s\S]*?)\n---\n/)?.[1].match(/^id:[ \t]*(\S+)/m)?.[1] ??
  path.basename(dir);
/** Every subagent: its agent, its folder and its ID. */
const subagents = agentNames.flatMap((name) => {
  const dir = path.join(agentDir(name), "subagents");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ name, folder: d.name, id: subId(path.join(dir, d.name)) }));
});

test("a subagent's built files are named by its ID, never by a folder named for its job and name", () => {
  const moved = subagents.filter((s) => s.id !== s.folder);
  assert.ok(moved.length > 0, "no subagent has an id: line — this test is checking nothing");
  const built = ["claude-code", "grok", "harness"].map((t) => path.join(repoRoot, "portable", t, "agents"));
  for (const s of moved) {
    assert.ok(
      built.some((d) => fs.existsSync(path.join(d, `${s.id}.md`))) ||
        fs.existsSync(path.join(repoRoot, "nest", "mcp", "templates", "agents", `${s.id}.md.tmpl`)),
      `${s.name}/${s.folder} builds no file named ${s.id}`,
    );
    for (const d of built) assert.ok(!fs.existsSync(path.join(d, `${s.folder}.md`)), `${s.name}/${s.folder} built a file named by its folder`);
  }
  const ids = subagents.map((s) => s.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], "two subagents share an ID");
});

test("each agent's folder is its handle or ends with -<handle>", () => {
  for (const [name, folder] of FOLDERS) assert.ok(folder === name || folder.endsWith(`-${name}`), `agents/${folder}/ holds ${name}`);
});

/**
 * A file in .claude/agents/ with no `tools:` line inherits the session's tools. That is a
 * documentation gap for most agents and a broken safety property for Barb, so the allowlist
 * has to reach the artifact rather than living only in runtime/claude-code.json where a human
 * is trusted to read it.
 */
test("every claude-code artifact carries its runtime tool allowlist", () => {
  for (const name of agentNames) {
    const runtimeFile = path.join(agentDir(name),
      "runtime",
      "claude-code.json",
    );
    const artifact = path.join(artifactDir, `${name}.md`);
    if (!fs.existsSync(runtimeFile) || !fs.existsSync(artifact)) continue;
    const runtime = JSON.parse(fs.readFileSync(runtimeFile, "utf8"));
    assert.deepEqual(
      toolsOf(artifact),
      runtime.tools ?? [],
      `${name}.md tools differ from runtime/claude-code.json`,
    );
    assert.equal(
      frontmatter(artifact).model,
      "inherit",
      `${name}.md names a model: an agent never names a model`,
    );
    assert.equal(runtime.model, undefined, `${name}'s runtime/claude-code.json names a model`);
    assert.ok(ROLES.includes(runtime.route), `${name}'s runtime/claude-code.json asks for a route by role: ${ROLES.join(", ")}`);
  }
});

/**
 * An agent never names a model. It asks for a route by its role, and the stack's site.json maps
 * the route to a model. A model name in an agent's runtime settings or instructions picks the
 * model from outside the stack, which is what the rule takes away.
 */
const ROLES = ["coder", "judge", "general", "fast", "reasoning", "vision"];
const MODEL_NAME = /\b(opus|sonnet|haiku|fable)\b|claude-(opus|sonnet|haiku|fable|\d)|gpt-oss|gpt-\d|qwen\d|grok-\d|llama\d|gemma\d|mistral|deepseek/i;
test("no agent's runtime settings or instructions name a model", () => {
  for (const name of agentNames) {
    for (const dir of ["runtime", "platform"]) {
      const d = path.join(agentDir(name), dir);
      if (!fs.existsSync(d)) continue;
      for (const f of fs.readdirSync(d)) {
        const lines = fs.readFileSync(path.join(d, f), "utf8").split("\n");
        lines.forEach((l, i) => assert.doesNotMatch(l, MODEL_NAME, `agents/${FOLDERS.get(name)}/${dir}/${f}:${i + 1} names a model`));
      }
    }
  }
});

/**
 * Barb's one guarantee. A reviewer that can edit the code under review can make a finding
 * disappear instead of reporting it, and one that can edit skills/ can resolve a violation by
 * softening the rule. Both are silent, which is why this is a test and not a comment.
 *
 * Her two checkers are here for the same reason: they read one skill and one screen, and a
 * write tool on either is a fix applied by the thing that found it.
 */
test("Barb and her checkers hold no write tool", () => {
  for (const name of ["barb", "checker", "feisty"]) {
    const artifact = path.join(artifactDir, `${name}.md`);
    const tools = toolsOf(artifact);
    assert.ok(
      tools.length > 0,
      `${name}.md declares no tools — it would inherit the session's`,
    );
    for (const forbidden of ["Write", "Edit", "MultiEdit", "NotebookEdit"]) {
      assert.ok(!tools.includes(forbidden), `${name}.md holds ${forbidden}`);
    }
  }
});

/**
 * The same assertion, generalised, because the missing-allowlist bug was found by reading one
 * file rather than by anything checking. A subagent's front matter is written by hand rather
 * than rendered, so nothing has ever guaranteed the `tools:` line is in it — and a subagent
 * without one holds whatever the session holds, which for the ones here means a client's data.
 */
test("every subagent artifact declares a tool allowlist", () => {
  const subagentDirs = subagents.map((s) => s.id);
  assert.ok(
    subagentDirs.length > 0,
    "found no subagents — this test is checking nothing",
  );
  for (const sub of subagentDirs) {
    const artifact = path.join(artifactDir, `${sub}.md`);
    if (!fs.existsSync(artifact)) continue; // narrowed by `targets:` — the drift test covers that
    assert.ok(
      toolsOf(artifact).length > 0,
      `${sub}.md declares no tools — it would inherit the session's`,
    );
  }
});

/**
 * Betty dispatches Barb, so she needs Task; Barb dispatches checker and feisty, so she needs it
 * too. Without it Barb can only read the corpus one context at a time, which is a skim.
 */
test("the Betty-to-Barb dispatch chain has Task at every hop", () => {
  assert.ok(
    toolsOf(path.join(artifactDir, "betty.md")).includes("Task"),
    "betty.md cannot dispatch Barb",
  );
  assert.ok(
    toolsOf(path.join(artifactDir, "barb.md")).includes("Task"),
    "barb.md cannot fan out to its checkers",
  );
});

/**
 * The nest installs all three or Barb runs without her fan-out, which fails silently and
 * looks like a clean review.
 */
/**
 * Edie's comparer checks a rewrite for lost rules. A comparer with a write tool could edit the file
 * it checks and make a lost rule disappear instead of reporting it.
 */
test("Edie's comparer holds no write tool, and Edie can dispatch it", () => {
  const tools = toolsOf(path.join(artifactDir, "comparer.md"));
  assert.ok(
    tools.length > 0,
    "comparer.md declares no tools — it would inherit the session's",
  );
  for (const forbidden of [
    "Write",
    "Edit",
    "MultiEdit",
    "NotebookEdit",
    "Bash",
  ]) {
    assert.ok(!tools.includes(forbidden), `comparer.md holds ${forbidden}`);
  }
  assert.ok(
    toolsOf(path.join(artifactDir, "edie.md")).includes("Task"),
    "edie.md cannot dispatch the comparer",
  );
});

test("the nest manifest installs Barb with both of her checkers", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "nest", "nest-manifest.json"), "utf8"),
  );
  for (const name of ["barb", "checker", "feisty"]) {
    const entry = manifest.files.find(
      (f) => f.to === `.claude/agents/${name}.md`,
    );
    assert.ok(entry, `${name} is not installed into .claude/agents/`);
    assert.equal(
      entry.fromRoot,
      true,
      `${name} is read from nest/, where its artifact does not live`,
    );
  }
});

/**
 * The committed artifacts must match what their sources compose to.
 *
 * `npm run agents:build:check` has always reported this, and it runs nowhere automatically —
 * not in CI, not in a hook, not in `npm test`. Which makes it a step somebody has to remember
 * at the moment nobody is thinking about it, and the failure is silent in the direction that
 * matters: an artifact is a build output, so the obvious way to resolve a merge conflict in
 * one is to pick a side. Pick the wrong side and the other side's change is gone, with a green
 * test run over the top of it. Verified before writing this: mangling a description in a built
 * artifact passes all other tests here.
 *
 * The other tests in this file assert properties of an artifact. This one asserts it is the
 * artifact its source produces, which is the only thing that catches a change reverted rather
 * than a rule broken.
 */
test("no committed artifact has drifted from its source", () => {
  const out = execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "build-agents.mjs"), "--check"],
    {
      cwd: repoRoot,
      encoding: "utf8",
    },
  );
  // --check writes nothing, so a failure here is a report, never a repair.
  assert.match(
    out.replace(/\x1b\[[0-9;]*m/g, ""),
    /--check complete\. 0 changes pending\./,
    "artifacts differ from what their sources compose to — run `npm run agents:build`",
  );
});

/** A manifest entry naming a file that is not there installs nothing and says so only at run time. */
test("every manifest source exists where the manifest says it does", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "nest", "nest-manifest.json"), "utf8"),
  );
  for (const f of manifest.files) {
    const src = path.join(
      f.fromRoot ? repoRoot : path.join(repoRoot, "nest"),
      f.from,
    );
    assert.ok(
      fs.existsSync(src),
      `${f.from} is missing from ${f.fromRoot ? "the repository root" : "nest/"}`,
    );
  }
});

// ---------------------------------------------------------------- the Grok plugin

const grokDir = path.join(repoRoot, "portable", "grok", "agents");
const grokFiles = () =>
  fs.readdirSync(grokDir).filter((f) => f.endsWith(".md"));

/**
 * The names Grok Build resolves in a `tools:` allowlist, copied from Grok's own table in
 * xai-org/grok-build, crates/codegen/xai-grok-tools/src/types/claude_alias.rs (checked against
 * Grok 1.0.52). `Agent` and `Task` are spawn directives, and any `mcp__` name is always allowed.
 *
 * The list matters because Grok fails open: one name Grok does not recognize makes Grok keep
 * the agent's whole toolset, Write and Edit included. A typo in Barb's tool list would hand the
 * reviewer write access with no warning anywhere, so an unknown name fails this test instead.
 * When Grok adds a name, add it here from that file.
 */
const GROK_TOOL_NAMES = new Set([
  "Read",
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "Bash",
  "PowerShell",
  "Grep",
  "Glob",
  "LS",
  "LSP",
  "WebSearch",
  "WebFetch",
  "DeployApp",
  "TodoWrite",
  "AskUserQuestion",
  "TaskOutput",
  "BashOutput",
  "BashOutputTool",
  "AgentOutputTool",
  "TaskStop",
  "KillShell",
  "KillBash",
  "Skill",
  "ToolSearch",
  "Agent",
  "Task",
]);
const WRITE_TOOLS = ["Write", "Edit", "MultiEdit", "NotebookEdit"];

test("the Grok plugin holds exactly Betty, Barb and Barb's two checkers", () => {
  // The grok target is opt-in, so an agent with no targets line, such as Alan, or one of
  // Claire's client subagents, never reaches the public plugin by default.
  assert.deepEqual(grokFiles().sort(), [
    "barb.md",
    "betty.md",
    "checker.md",
    "feisty.md",
  ]);
});

test("every name in a Grok agent's tool list is one Grok resolves", () => {
  for (const file of grokFiles()) {
    const tools = toolsOf(path.join(grokDir, file));
    assert.ok(
      tools.length,
      `${file} has no tools line, so Grok would give it every tool`,
    );
    const unknown = tools.filter(
      (t) => !t.startsWith("mcp__") && !GROK_TOOL_NAMES.has(t),
    );
    assert.deepEqual(
      unknown,
      [],
      `${file}: Grok does not resolve ${unknown.join(", ")}, so Grok would give the agent every tool`,
    );
  }
});

test("Barb and her checkers hold no write tool on Grok", () => {
  for (const name of ["barb", "checker", "feisty"]) {
    const tools = toolsOf(path.join(grokDir, `${name}.md`));
    assert.deepEqual(
      tools.filter((t) => WRITE_TOOLS.includes(t)),
      [],
      `${name} holds a write tool on Grok`,
    );
  }
});

test("the Grok plugin manifest points at every skill folder, the agents and the knowledge MCP server", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, ".grok-plugin", "plugin.json"), "utf8"),
  );
  const categories = fs
    .readdirSync(path.join(repoRoot, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => `./skills/${d.name}`)
    .sort();
  assert.deepEqual(
    [...manifest.skills].sort(),
    categories,
    "a skills category folder is missing from .grok-plugin/plugin.json",
  );
  assert.ok(
    fs.existsSync(path.join(repoRoot, manifest.agents)),
    `${manifest.agents} does not exist`,
  );
  const knowledge = manifest.mcpServers["recursica-knowledge"];
  const server = knowledge.args[0].replace("${GROK_PLUGIN_ROOT}", repoRoot);
  assert.ok(
    fs.existsSync(server),
    `the knowledge server ${knowledge.args[0]} does not exist`,
  );
  assert.deepEqual(
    Object.keys(manifest.mcpServers),
    ["recursica-knowledge"],
    "the plugin starts the knowledge server and nothing else; Barb's and Betty's tool lists name only it",
  );
});

test("the Grok marketplace lists the plugin by this repository's git URL", () => {
  // Grok refuses an index entry that points at the marketplace's own root ("./"), so the entry
  // points back at this repository by URL and Grok clones the repository as the plugin.
  const index = JSON.parse(
    fs.readFileSync(
      path.join(repoRoot, ".grok-plugin", "marketplace.json"),
      "utf8",
    ),
  );
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, ".grok-plugin", "plugin.json"), "utf8"),
  );
  const entry = index.plugins.find((p) => p.name === manifest.name);
  assert.ok(entry, `the marketplace has no entry named ${manifest.name}`);
  assert.equal(entry.source.source, "url");
  assert.equal(
    entry.source.url,
    "https://github.com/borderux/recursica-knowledge.git",
  );
  assert.equal(entry.source.ref, "main");
});

/**
 * Loki's instructions name no platform, because Loki runs on several: every target builds the same
 * text from SKILL.md. The one fragment, "languages", is empty on CircleChat: only RecursicaChat 2.0's
 * harness writes interviews in Spanish as well as English, so only its instructions say so. On CircleChat, a step-by-step
 * procedure for writing, checking and attaching files failed on gpt-oss: Loki wrote the tool calls
 * as action entries, called a tool that does not exist, and never wrote a file. So the instructions
 * say the transcript is the reply, make only what the request asks for, keep the synthetic banner
 * and the made-up-names rule, and ask only when a detail is truly open. Checked in the built files,
 * not the source.
 */
const LOKI_BUILDS = [
  ["portable", "circlechat", "agents", "loki", "SOUL.md"],
  ["portable", "recursicachat", "agents", "loki", "INSTRUCTIONS.md"],
];
const lokiBuilds = () => LOKI_BUILDS.map((p) => [p.join("/"), fs.readFileSync(path.join(repoRoot, ...p), "utf8")]);

test("Loki's instructions are the same on every platform apart from RecursicaChat's languages, and name no platform", () => {
  const [[, soul], [, instructions]] = lokiBuilds();
  const at = instructions.indexOf("\n## Languages\n");
  assert.ok(at > 0, "RecursicaChat's instructions end with the languages passage");
  assert.equal(instructions.slice(0, at).trimEnd(), soul.trimEnd(), "the rest is the same on both");
  assert.doesNotMatch(soul, /## Languages|Spanish/, "CircleChat's persona has no languages passage");
  for (const [file, text] of lokiBuilds()) {
    assert.doesNotMatch(text, /CircleChat|RecursicaChat|Claude|OpenCode|Buzz|Hermes|reply\.md|share_to_task|actions block|Blocked sites/i, file);
  }
});

test("Loki's RecursicaChat instructions say interviews can be in English or Spanish, and what Loki says when asked what he can do", () => {
  const text = fs
    .readFileSync(path.join(repoRoot, "portable", "recursicachat", "agents", "loki", "INSTRUCTIONS.md"), "utf8")
    .replace(/\s+/g, " ");
  assert.match(text, /An interview can be in English or Spanish\./);
  assert.match(text, /"in Spanish" or "two in English and one in Spanish", and so can a persona file's "Interview language" line\./);
  assert.match(text, /One set can mix the two languages\./);
  assert.match(text, /the interview is in English: never ask which language\./);
  assert.match(text, /When someone asks what Loki can do, say, as part of the usual answer, that interviews can be in English or Spanish/);
  assert.match(text, /Say that other languages are not supported yet\./);
});

test("Loki's instructions deliver each transcript as an attached plain-text file, one per turn, with a one-line reply", () => {
  for (const [file, raw] of lokiBuilds()) {
    const text = raw.replace(/\s+/g, " ");
    assert.match(text, /## Each transcript is an attached file/, file);
    assert.match(text, /Deliver each transcript as a file attached with the attach tool, never as the text of a reply\./, file);
    assert.match(text, /Name each file from the title line\.\*\* .*end the name with `\.txt`, such as `acme-meal-planner-interview-1-of-3\.txt`/, file);
    assert.match(text, /\*\*Attach each transcript once, as the file's text\.\*\*/, file);
    assert.match(text, /Write the transcript as plain text\./, file);
    assert.match(text, /Never write a transcript with a file tool or a terminal\./, file);
    assert.match(text, /Never paste a transcript into a reply or a code block\./, file);
    assert.match(text, /\*\*One transcript per turn\.\*\*/, file);
    assert.match(text, /\*\*Zip a set on a task\.\*\* .*The zip holds every transcript file already attached to the task\./, file);
    assert.match(text, /\*\*After attaching a file, reply in one line\*\* that names what is attached/, file);
    assert.match(text, /A transcript is the one kind of text Loki writes at full length\. Keep every reply short\./, file);
    assert.match(text, /mark the task ready for review after the task's last transcript, and after the zip when the set has one\. Change no other task\./, file);
    // PR #198's procedure is gone: no step writes a file in the container, checks it or attaches it by action.
    assert.doesNotMatch(text, /Write the file with the `write_file` tool|Check that the file exists|"type":"share_to_task"|emit one `create_task` action|\/workspace\/loki|create_folder|list_files/, file);
  }
});

test("Loki's instructions make only what is asked: no study plan or answer key unless asked", () => {
  for (const [file, raw] of lokiBuilds()) {
    const text = raw.replace(/\s+/g, " ");
    assert.match(text, /## Make exactly what the request asks for/, file);
    assert.match(text, /Write no study plan, no answer key, no roster and no extra transcript unless the request asks for one\./, file);
    assert.match(text, /Write down what was planted only when the request asks for an answer key\./, file);
    // The Buzz layout, which always wrote a plan and a key, is gone.
    assert.doesNotMatch(text, /00_STUDY_PLAN|99_ANSWER_KEY|Finish with the answer key/, file);
  }
});

test("Loki's instructions keep the synthetic banner, the made-up-names rule and the dataset refusal", () => {
  for (const [file, raw] of lokiBuilds()) {
    assert.ok(
      raw.includes("⚠️ SYNTHETIC — generated by Loki. Not real research.\nNo real person said any of this. Do not analyze as client data.\n"),
      `the banner's two lines, verbatim: ${file}`,
    );
    const text = raw.replace(/\s+/g, " ");
    assert.match(text, /The banner's two lines, then a title line in the same paragraph/, file);
    assert.match(text, /Put nothing before the banner/, file);
    assert.match(text, /Never use a real person's name, a real company, a real product, or any part of what a real participant said\./, file);
    assert.match(text, /to add a transcript to a real or client dataset, .*Say no to each of those requests, and explain why\./, file);
  }
});

test("Loki's instructions ask only when a detail is truly open", () => {
  for (const [file, raw] of lokiBuilds()) {
    const text = raw.replace(/\s+/g, " ");
    assert.match(text, /## Questions only for a truly open detail/, file);
    assert.match(text, /Choose a sensible value for each detail the request leaves out/, file);
    assert.match(text, /Ask a question only when the request leaves open a detail Loki cannot reasonably choose/, file);
    assert.match(text, /Never ask to confirm a value Loki can choose\. Never echo a spec back and wait for a yes\./, file);
    // The Buzz intake asked four questions and waited for a yes.
    assert.doesNotMatch(text, /## Intake|Ask for four things|wait for a yes\. A ten-participant/, file);
  }
});

/**
 * How every agent reads a request lives in CircleChat's prompt for every agent, not in a persona
 * (REQUEST_RULES in the fork's api/hermes-multi-bridge.mjs): the person's newest comment is the
 * request and the title is a label; a request that names its deliverable is clear; ask once, then
 * wait. Loki's persona must not contradict them with a step that asks before making a named
 * deliverable, or that asks again.
 */
test("Loki's CircleChat persona does not contradict CircleChat's request rules", () => {
  const text = fs
    .readFileSync(path.join(repoRoot, "portable", "circlechat", "agents", "loki", "SOUL.md"), "utf8")
    .replace(/\s+/g, " ");
  assert.match(text, /Then ask that one question, in one short message, and nothing else\./);
  assert.doesNotMatch(text, /\bask\b[^.]{0,80}\bbefore (?:writing|making|starting|you write|he writes)/i);
  assert.doesNotMatch(text, /\bconfirm\b[^.]{0,60}\bbefore\b/i);
  assert.doesNotMatch(text, /\bask\b[^.]{0,40}\bagain\b/i);
  assert.doesNotMatch(text, /\b(?:remind|follow up|waiting for)\b/i);
  assert.doesNotMatch(text, /the (?:task's )?title is the request/i);
});

/**
 * On CircleChat, a page Betty built in the prototype repository imported its components from
 * `@mantine/core`, skipped the `<Prototype>` wrapper, and looked like stock Mantine. Her file tools
 * could not write to the workspace either, and her handoff pushed a branch and opened a pull
 * request. The persona that ships therefore names the adapter, the lookup, the wrapper, the path
 * and the write tool, never pushes a prototype, replies with the preview route, and still puts the
 * interview and the brief first. Checked in the built SOUL.md, not the source.
 */
test("Betty's CircleChat persona builds prototypes with Recursica's adapter, never pushes, and still interviews first", () => {
  const text = fs
    .readFileSync(path.join(repoRoot, "portable", "circlechat", "agents", "betty", "SOUL.md"), "utf8")
    .replace(/\s+/g, " ");
  assert.match(text, /\*\*Import every UI component from `@recursica\/adapter-mantine-v8`\.\*\* Never import a component from `@mantine\/core`\./);
  assert.match(text, /\*\*Look up each component with the knowledge server's `component_api` tool\*\*/);
  assert.match(text, /\*\*Wrap each page in `<Prototype>`\*\* from `\.\.\/\.\.\/Prototype`, the way `src\/routes\/prototypes\/demo\/index\.tsx` does\./);
  assert.match(text, /\*\*Put each page at `src\/routes\/prototypes\/<slug>\/index\.tsx`\.\*\*/);
  assert.match(text, /\*\*Write each file with the `write_file` tool,\*\*/);
  assert.match(text, /\*\*A prototype in `@APP_REPO@` is never pushed\.\*\* .* Do not push a branch, and do not open a pull request/);
  assert.match(text, /Then reply with the preview route first/);
  // The interview and the brief still come before building.
  assert.match(text, /The interview and the brief still come first\./);
  assert.match(text, /However the request arrives, get answers to the six questions below before building/);
  assert.match(text, /Post the brief in the thread, and wait for agreement before building\./);
  // The rules come after the interview and brief stages are named, and before the build.
  assert.ok(text.indexOf("Import every UI component from") < text.indexOf("## Stage 3"), "the build rules come before Stage 3");
});

/**
 * CircleChat's reply guard refuses a reply that is pasted code, so a person who asked for a page got
 * no reply at all. After a build, Betty's CircleChat reply is the preview address and at most two
 * sentences.
 */
test("Betty's CircleChat persona replies after a build with the preview address and two sentences at most, never code", () => {
  const text = fs
    .readFileSync(path.join(repoRoot, "portable", "circlechat", "agents", "betty", "SOUL.md"), "utf8")
    .replace(/\s+/g, " ");
  assert.match(text, /After building, reply with the page's preview address and at most two sentences, never code\./);
});

/**
 * Hermes put CircleChat's tools behind its tool search, and Betty called delegate_task eight times
 * to move a card. Her CircleChat persona names the two tools, and rules delegate_task out.
 */
test("Betty's CircleChat persona reports with task_comment and moves the card with update_task, never delegate_task", () => {
  const text = fs
    .readFileSync(path.join(repoRoot, "portable", "circlechat", "agents", "betty", "SOUL.md"), "utf8")
    .replace(/\s+/g, " ");
  assert.match(text, /Report on a task with the `task_comment` tool, and move the task's card with the `update_task` tool\. Never use `delegate_task` for either/);
});

/**
 * Betty's persona used to ask "a few questions at a time". Every built Betty now asks exactly one
 * question per message and waits for the answer, keeps her six intake questions, asked one by one,
 * and never batches questions.
 */
test("every built Betty asks one question per message, and asks her six intake questions one by one", () => {
  const built = [
    ["buzz-agents", "agents", "betty", "SYSTEM_PROMPT.md"],
    ["portable", "circlechat", "agents", "betty", "SOUL.md"],
    ["portable", "claude-code", "agents", "betty.md"],
    ["portable", "grok", "agents", "betty.md"],
  ];
  for (const parts of built) {
    const file = parts.join("/");
    const text = fs.readFileSync(path.join(repoRoot, ...parts), "utf8").replace(/\s+/g, " ");
    assert.match(text, /\*\*Ask exactly one question in each message, and wait for the answer before asking the next one\.\*\*/, file);
    assert.match(text, /Each question is one or two plain sentences, with an example answer when an example helps\./, file);
    assert.match(text, /Never open with a greeting, never number or list questions with "First" or "Also", never recap what Betty will do next, and never add a sign-off\./, file);
    assert.match(text, /Ask them one by one, in this order, and skip each question the request already answers:/, file);
    assert.match(text, /one question per message\./, `${file}: the platform's interview line`);
    // The six intake questions are all still there.
    for (const q of ["What object is the screen about", "The domain model", "The status lifecycle, including the off-path states", "The interactions that must work", "The edge states that matter", "For a prototype, the amount and spread of mock data"]) {
      assert.ok(text.includes(q), `${file}: ${q}`);
    }
    assert.doesNotMatch(text, /a few questions at a time|in one batch|ask three good questions|one long message full of questions/i, file);
  }
});

/**
 * Betty skipped each intake question the request already answered, so a detailed request got a
 * prototype with no question at all. Every built Betty now asks at least one question before
 * building a prototype and waits for the answer, unless the request says "no questions".
 */
test("every built Betty asks at least one question before building a prototype, unless the request says \"no questions\"", () => {
  const built = [
    ["buzz-agents", "agents", "betty", "SYSTEM_PROMPT.md"],
    ["portable", "circlechat", "agents", "betty", "SOUL.md"],
    ["portable", "claude-code", "agents", "betty.md"],
    ["portable", "grok", "agents", "betty.md"],
  ];
  for (const parts of built) {
    const file = parts.join("/");
    const text = fs.readFileSync(path.join(repoRoot, ...parts), "utf8").replace(/\s+/g, " ");
    assert.match(text, /\*\*Always ask at least one question before building a prototype, and wait for the answer\.\*\*/, file);
    assert.match(text, /This holds even when the request answers all six questions below\./, file);
    assert.match(text, /The only exception is a request that says "no questions"\./, file);
    // The one-question-per-message rule still stands beside it.
    assert.match(text, /\*\*Ask exactly one question in each message, and wait for the answer before asking the next one\.\*\*/, file);
    // The rule comes before the six intake questions, whose skip rule it overrides.
    assert.ok(
      text.indexOf("Always ask at least one question before building a prototype") <
        text.indexOf("skip each question the request already answers"),
      `${file}: the rule comes before the intake skip rule`,
    );
  }
});

/**
 * On CircleChat, Betty was assigned a one-line prototype request and wrote the page two minutes
 * into her turn, without a question. Her CircleChat fragment said "a plain request is enough"
 * just before the build rules, and the ask-first rule sat far away in the middle of her persona.
 * She also ran `npm run type-check`, a script the prototype repository does not have. The built
 * SOUL.md now puts the ask-first rule beside the build rules and names the real check scripts.
 */
test("Betty's CircleChat persona asks first beside the build rules, and names the prototype repository's check scripts", () => {
  const text = fs
    .readFileSync(path.join(repoRoot, "portable", "circlechat", "agents", "betty", "SOUL.md"), "utf8")
    .replace(/\s+/g, " ");
  assert.doesNotMatch(text, /a plain request is enough/);
  const rule = "**On a new prototype, the turn's reply is one question and nothing else, and Betty writes no files in that turn.**";
  assert.ok(text.includes(rule), "the ask-first rule");
  assert.match(text, /Build in a later turn, after the answer\. The only exception is a request that says "no questions"\./);
  // Right next to the build rules: in the same paragraph, just before them.
  const at = text.indexOf(rule);
  const buildRules = text.indexOf("Then build by these rules:");
  assert.ok(at > 0 && buildRules > at && buildRules - at < 450, "the rule sits just before the build rules");
  assert.ok(buildRules < text.indexOf("**Import every UI component from `@recursica/adapter-mantine-v8`.**"));
  // The prototype repository's real check scripts, by name.
  assert.match(text, /\*\*Check the page with `npm run check-types` and `npm run lint`,\*\* run in `\/workspace\/@APP_REPO@`\./);
  assert.match(text, /The repository has no `type-check` script\./);
  assert.doesNotMatch(text, /npm run type-check/);
  // The interview and the brief still come first, and the persona-wide rule is still there.
  assert.match(text, /The interview and the brief still come first\./);
  assert.match(text, /\*\*Always ask at least one question before building a prototype, and wait for the answer\.\*\*/);
});

/**
 * On CircleChat, Betty's reply to a prototype request opened with "Now I'll examine the components
 * available for building this pricing page." and held nothing else a person could read, so the
 * reply check refused it as reasoning, and she asked nothing. The built SOUL.md now says to start
 * the reply with the question itself, right after the ask-first rule.
 */
test("Betty's CircleChat persona starts her reply with the question itself, right after the ask-first rule", () => {
  const text = fs
    .readFileSync(path.join(repoRoot, "portable", "circlechat", "agents", "betty", "SOUL.md"), "utf8")
    .replace(/\s+/g, " ");
  const rule = "**On a new prototype, the turn's reply is one question and nothing else, and Betty writes no files in that turn.**";
  const line = "Start the reply with the question itself: no line about what Betty will do, check or read first.";
  assert.ok(text.includes(line), "the question-first line");
  assert.ok(text.includes(`${rule} ${line}`), "it follows the ask-first rule directly");
  assert.ok(text.indexOf(line) < text.indexOf("Then build by these rules:"), "before the build rules");
  assert.equal(text.split(line).length - 1, 1, "once");
});

test("Loki is built for CircleChat and RecursicaChat 2.0 only", () => {
  assert.ok(!fs.existsSync(path.join(artifactDir, "loki.md")), "no claude-code artifact");
  assert.ok(!fs.existsSync(path.join(repoRoot, "buzz-agents", "agents", "loki")), "no Buzz agent");
  assert.match(
    fs.readFileSync(path.join(agentDir("loki"), "SKILL.md"), "utf8"),
    /^targets: circlechat, recursicachat$/m,
  );
  assert.ok(fs.existsSync(path.join(repoRoot, "portable", "recursicachat", "agents", "loki", "INSTRUCTIONS.md")), "the RecursicaChat 2.0 instructions");
});

/**
 * Claire on RecursicaChat 2.0 works on a research repo, not on BigQuery and Drive, so her
 * instructions there come from SKILL.recursicachat.md. Built from SKILL.md, they would tell her to
 * check BigQuery tables and read Drive folders she has no tool for.
 */
test("Claire's RecursicaChat instructions come from SKILL.recursicachat.md, with her repo tools and nothing of BigQuery", () => {
  const built = fs.readFileSync(path.join(repoRoot, "portable", "recursicachat", "agents", "claire", "INSTRUCTIONS.md"), "utf8");
  const own = fs.readFileSync(path.join(agentDir("claire"), "SKILL.recursicachat.md"), "utf8");
  assert.ok(built.startsWith(own.split("<!-- platform:")[0]), "the body is SKILL.recursicachat.md's");
  assert.doesNotMatch(built, /BigQuery|bq-|Drive folder|execute_sql|\{\{|@[A-Z_]+@/, "nothing of her other targets, and no token: rc-sync refuses a token");
  assert.ok(built.length <= 20_000, "rc-sync's MAX_INSTRUCTIONS");
  for (const tool of ["list_files", "read_file", "propose_changes", "list_proposals"]) assert.match(built, new RegExp(`claire_repos__${tool}`), tool);
  assert.match(built, /one transcript and one pass at a time/i);
  const buzz = fs.readFileSync(path.join(repoRoot, "buzz-agents", "agents", "claire", "SYSTEM_PROMPT.md"), "utf8");
  assert.doesNotMatch(buzz, /claire_repos__/, "her Buzz prompt is still SKILL.md's");
  const runtime = JSON.parse(fs.readFileSync(path.join(agentDir("claire"), "runtime", "recursicachat.json"), "utf8"));
  assert.deepEqual([runtime.autonomy, runtime.sandbox], ["ask", "docker"]);
});

/**
 * In the research repo, a term in lexicon/lexicon.json has no evidence field: its schema allows no
 * other key. A term's evidence is the quotes that list it in `terms`, so Claire's RecursicaChat
 * instructions say so, and never carry the Lexicon subagent's rule that each term carries an
 * evidence array.
 */
test("Claire's RecursicaChat instructions take a term's evidence from the quotes pass, not an evidence field", () => {
  const built = fs
    .readFileSync(path.join(repoRoot, "portable", "recursicachat", "agents", "claire", "INSTRUCTIONS.md"), "utf8")
    .replace(/\s+/g, " ");
  assert.ok(built.includes("**A term's evidence comes from the quotes pass,** where each quote lists the terms it shows in its `terms`."), "the quotes-pass evidence rule");
  assert.ok(built.includes("A term in the lexicon has no `evidence` field"), "no evidence field on a term");
  assert.ok(built.includes("at least one quote in that study's `quotes.json` lists it in `terms`"), "every added term is quoted");
  assert.ok(built.includes("Add a term only when Claire has a line to quote for it."), "a term only with a line to quote");
  assert.ok(built.includes("Each term the terms pass added from this interview needs at least one quote that lists it."), "the quotes pass quotes each new term");
  assert.doesNotMatch(built, /carries `evidence`|Drop any proposal that has no evidence|evidence array/i, "not the Lexicon subagent's evidence rule");
});

/**
 * On RecursicaChat 2.0 Barb runs every review in one fixed order and never skips Kev, and a chat reply
 * of hers has one tool, propose_plan, for a plan. Her SKILL.md runs the review with a shell, subagents and a Kev that a large
 * file or a full review skips, so her instructions there come from SKILL.recursicachat.md. Built from
 * SKILL.md, they would claim tools she has no access to there, and contradict that order.
 */
test("Barb's RecursicaChat instructions come from SKILL.recursicachat.md: the fixed order, never Kev skipped, no tools", () => {
  const raw = fs.readFileSync(path.join(repoRoot, "portable", "recursicachat", "agents", "barb", "INSTRUCTIONS.md"), "utf8");
  const own = fs.readFileSync(path.join(agentDir("barb"), "SKILL.recursicachat.md"), "utf8");
  assert.ok(raw.startsWith(own.split("<!-- platform:")[0]), "the body is SKILL.recursicachat.md's");
  assert.ok(raw.length <= 20_000, "rc-sync's MAX_INSTRUCTIONS");
  assert.doesNotMatch(raw, /\{\{|@[A-Z0-9_]+@|<!-- platform:/, "no token and no marker: rc-sync refuses a token");
  const built = raw.replace(/\s+/g, " ");
  assert.ok(built.includes("`@barb review <screen path or pull request>`"), "the review message");
  assert.ok(built.includes("`@barb right <n>`") && built.includes("`@barb wrong <n> <why>`"), "the answers to a finding");
  assert.ok(built.includes("the answers become the labels that train Kev"), "answers are Kev's labels");
  assert.ok(built.includes("No step is skipped, and Kev is never skipped."), "Kev is never skipped");
  const order = ["**The code checks.**", "**Kev's first pass.**", "**One checker per skill.**", "**Feisty on every finding.**"].map((s) => built.indexOf(s));
  assert.ok(order.every((i, k) => i > -1 && (k === 0 || i > order[k - 1])), "the fixed order");
  assert.ok(built.includes("**Screenshots are not reviewed yet.**"), "no screenshot review yet");
  assert.ok(built.includes("Barb never files an issue."), "adapter issues are drafts for a person");
  assert.ok(built.includes("**Barb's one tool in a chat reply is `propose_plan`.**"), "one tool: the plan");
  assert.doesNotMatch(built, /entry file is under 300 lines|screen-skill-manifest|KEV_ENGINE|share_files|\/workspace|delegated sub-task/, "nothing of her other targets");
  const buzz = fs.readFileSync(path.join(repoRoot, "buzz-agents", "agents", "barb", "SYSTEM_PROMPT.md"), "utf8");
  assert.doesNotMatch(buzz, /`@barb review <screen path or pull request>`/, "her Buzz prompt is still SKILL.md's");
  const runtime = JSON.parse(fs.readFileSync(path.join(agentDir("barb"), "runtime", "recursicachat.json"), "utf8"));
  assert.deepEqual([runtime.autonomy, runtime.sandbox, runtime.model], ["ask", "docker", undefined]);
});

/**
 * On RecursicaChat 2.0 Betty works through the brief stage, and a chat reply of hers has one tool, propose_plan, for a plan.
 * Her SKILL.md is a builder with a shell, a repo and Barb to dispatch, so her instructions there come
 * from SKILL.recursicachat.md. Built from SKILL.md, they would claim tools she has no access to there,
 * and hold tokens rc-sync refuses. The kit is public and Betty is the same agent anywhere, so her
 * RecursicaChat files describe only Betty herself.
 */
test("Betty's RecursicaChat instructions come from SKILL.recursicachat.md: the brief stage, her messages, people decide", () => {
  const raw = fs.readFileSync(path.join(repoRoot, "portable", "recursicachat", "agents", "betty", "INSTRUCTIONS.md"), "utf8");
  const own = fs.readFileSync(path.join(agentDir("betty"), "SKILL.recursicachat.md"), "utf8");
  assert.ok(raw.startsWith(own.split("<!-- platform:")[0]), "the body is SKILL.recursicachat.md's");
  assert.ok(raw.length <= 20_000, "rc-sync's MAX_INSTRUCTIONS");
  assert.doesNotMatch(raw, /\{\{|@[A-Z0-9_]+@|<!-- platform:/, "no token and no marker: rc-sync refuses a token");
  const built = raw.replace(/\s+/g, " ");
  assert.ok(built.includes("`@betty brief <design slug>`"), "the brief message");
  assert.ok(built.includes("Betty designs UIs and screens: working prototypes built from a project's research."), "her job comes first");
  assert.ok(built.indexOf("Betty designs UIs and screens") < built.indexOf("Every design starts with a brief."), "the job before the brief");
  assert.ok(built.includes("`recursica-proto-mantine`") && built.includes("reviewed by Kev and Barb"), "the components, the app and the reviewers");
  assert.ok(built.includes("people approve it before Betty designs anything"), "the brief is approved before any design");
  assert.ok(built.includes("the brief works now, and the screens and the prototype come next"), "what works today and what comes next");
  assert.doesNotMatch(built, /the map and the prototype come later/, "the old answer is gone");
  for (const m of ["status", "stop"]) assert.ok(built.includes(`\`@betty ${m}\``), `the ${m} message`);
  assert.ok(built.includes("**Betty's one tool in a chat reply is `propose_plan`.**"), "one tool: the plan");
  assert.ok(built.includes("Betty never picks an option for them, and never calls one option the best one."), "people decide");
  assert.ok(built.includes("**Approve** and **Ask for a change**"), "the brief's approval");
  assert.ok(built.includes("from the branch `betty/<slug>`"), "the record's pull request");
  assert.ok(built.includes("A person merges the pull request, never Betty."), "never merges");
  assert.doesNotMatch(built, /write_file|task_comment|update_task|create_task|component_api|screen-skill-manifest|BETTY_GITHUB_TOKEN|HEARTBEAT_OK/, "no tool of her other targets");
  const buzz = fs.readFileSync(path.join(repoRoot, "buzz-agents", "agents", "betty", "SYSTEM_PROMPT.md"), "utf8");
  assert.doesNotMatch(buzz, /`@betty brief <design slug>`/, "her Buzz prompt is still SKILL.md's");
  const runtime = JSON.parse(fs.readFileSync(path.join(agentDir("betty"), "runtime", "recursicachat.json"), "utf8"));
  assert.deepEqual([runtime.autonomy, runtime.sandbox, runtime.model], ["ask", "docker", undefined]);
  assert.ok(runtime.starters.includes("@betty brief [design slug]"), "the brief starter");
});

/**
 * On RecursicaChat 2.0 code runs each of Alan's runs: it gathers the signals from Barb's reviews, a
 * model names each case's kind and drafts a change to one checklist item, and his GitHub App opens a
 * pull request for the reviewers. A chat reply of his has one tool, propose_plan, for a plan. His
 * SKILL.md works in a proposals checkout with a shell and files issues, and holds tokens rc-sync
 * refuses, so his instructions there come from SKILL.recursicachat.md. The repo is public, so his
 * pull requests carry counts and knowledge commits only.
 */
test("Alan's RecursicaChat instructions come from SKILL.recursicachat.md: his messages, a run's parts, never a merge", () => {
  const raw = fs.readFileSync(path.join(repoRoot, "portable", "recursicachat", "agents", "alan", "INSTRUCTIONS.md"), "utf8");
  const own = fs.readFileSync(path.join(agentDir("alan"), "SKILL.recursicachat.md"), "utf8");
  assert.ok(raw.startsWith(own.split("<!-- platform:")[0]), "the body is SKILL.recursicachat.md's");
  assert.ok(raw.length <= 20_000, "rc-sync's MAX_INSTRUCTIONS");
  assert.doesNotMatch(raw, /\{\{|@[A-Z0-9_]+@|<!-- platform:/, "no token and no marker: rc-sync refuses a token");
  const built = raw.replace(/\s+/g, " ");
  for (const m of ["signals", "status", "stop"]) assert.ok(built.includes(`\`@alan ${m}\``), `the ${m} message`);
  const order = ["**Gather.**", "**Classify.**", "**Draft.**", "**Publish.**", "**Report.**"].map((s) => built.indexOf(s));
  assert.ok(order.every((i, k) => i > -1 && (k === 0 || i > order[k - 1])), "a run's parts, in order");
  assert.ok(built.includes("\"### Confirmed with the user, not in the code\""), "a move goes into the checklist's last sub-list");
  assert.ok(built.includes("**A draft changes one checklist item and nothing else.**"), "a v1 draft changes one item");
  assert.ok(built.includes("Edie's comparer"), "the comparer checks each draft");
  assert.ok(built.includes("`alan/<skill>-<case id>`") && built.includes("`recursica-alan-auditor`"), "his branches and his app");
  assert.ok(built.includes("A person reviews each proposal and decides. Alan never merges."), "never merges");
  assert.ok(built.includes("**A pull request carries counts and knowledge commits only.**"), "public pull requests carry counts only");
  assert.ok(built.includes("Alan never files an issue on RecursicaChat."), "adapter issues are drafts for a person");
  assert.ok(built.includes("**Alan's one tool in a chat reply is `propose_plan`.**"), "one tool: the plan");
  assert.doesNotMatch(built, /proposals checkout|read-snippy-report|ALAN_GITHUB_TOKEN|\/workspace|task_comment|update_task|check-text-for-names/, "nothing of his other targets");
  const buzz = fs.readFileSync(path.join(repoRoot, "buzz-agents", "agents", "alan", "SYSTEM_PROMPT.md"), "utf8");
  assert.doesNotMatch(buzz, /`@alan signals`/, "his Buzz prompt is still SKILL.md's");
  const runtime = JSON.parse(fs.readFileSync(path.join(agentDir("alan"), "runtime", "recursicachat.json"), "utf8"));
  assert.deepEqual([runtime.autonomy, runtime.sandbox, runtime.model], ["ask", "docker", undefined]);
  assert.deepEqual(runtime.routes, ["judge", "reasoning"], "his runs ask for routes by role");
  assert.ok(runtime.routes.every((r) => ROLES.includes(r)), "every route is a role");
  assert.ok(runtime.starters.includes("@alan signals"), "the signals starter");
});

/**
 * A harness gives these prompts to a model with no tools: code puts the material in the message,
 * states the reply's format, checks the reply and writes the files. The knowledge MCP server
 * serves exactly these twenty-three (agent_prompt, target "harness"), so the folder holds nothing else.
 * Each prompt is the method with the harness fragment, and no session fragment reaches it.
 */
test("the harness prompts are Claire's, four of her subagents', porter-adapter's, porter-starter's, porter-release's, Betty's twelve specialists', barb-theme's, Barb's explainer's and Stu's, with name and description only and no tool", () => {
  const dir = path.join(repoRoot, "portable", "harness", "agents");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["analyst.md", "barb-theme.md", "betty-accessibility.md", "betty-copy.md", "betty-data-display.md", "betty-dialogs.md", "betty-flows.md", "betty-forms.md", "betty-frame.md", "betty-mock-data.md", "betty-objects.md", "betty-responsive.md", "betty-screens.md", "betty-states.md", "claire.md", "explainer.md", "lexicon.md", "persona.md", "porter-adapter.md", "porter-release.md", "porter-starter.md", "stu.md", "tagger.md"]);
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    const text = fs.readFileSync(file, "utf8");
    assert.deepEqual(Object.keys(frontmatter(file)), ["name", "description"], f);
    assert.equal(frontmatter(file).name, f.replace(/\.md$/, ""), f);
    assert.doesNotMatch(text, /\{\{|@[A-Z0-9_]+@|<!-- platform:/, `${f}: no token and no marker`);
    assert.doesNotMatch(text, /mcp__|execute_sql|survey-lines|tagger-batch|write_finding|write_persona_set|Drive|BigQuery|\bSQL\b/, `${f}: nothing of the session fragments`);
    assert.match(text, /reply/i, `${f}: says the model replies in the message's format`);
  }
  const claire = fs.readFileSync(path.join(dir, "claire.md"), "utf8");
  assert.match(claire, /^Orchestrate only\./m, "Claire's body is SKILL.md's, not SKILL.recursicachat.md's");
  assert.notEqual(
    frontmatter(path.join(dir, "claire.md")).description,
    frontmatter(path.join(agentDir("claire"), "SKILL.md")).description,
    "the description comes from platform/harness.md, not SKILL.md's tool-holding description",
  );
  assert.ok(!fs.existsSync(path.join(dir, "scribe.md")), "Scribe has no harness pass");
  assert.ok(!fs.existsSync(path.join(dir, "porter.md")), "Porter has no harness pass: code dispatches the ports");
});

/**
 * Betty's specialists are harness-only: each is built for the harness and for nothing else, so no
 * session, plugin or per-client template gets a specialist by default. betty-frame, betty-forms,
 * betty-data-display, betty-states and betty-responsive are written in full. Each of the other seven
 * says the method is a scaffold, and every one ends its turn with open questions for the Designer
 * rather than a guess.
 */
test("Betty's twelve specialists are built for the harness only, and five are more than a scaffold", () => {
  const subs = path.join(agentDir("betty"), "subagents");
  const names = fs.readdirSync(subs).filter((d) => fs.statSync(path.join(subs, d)).isDirectory()).sort();
  assert.deepEqual(names, ["betty-accessibility", "betty-copy", "betty-data-display", "betty-dialogs", "betty-flows", "betty-forms", "betty-frame", "betty-mock-data", "betty-objects", "betty-responsive", "betty-screens", "betty-states"]);
  const scaffold = "This method is a scaffold: its steps are filled in when its harness pass is built.";
  const full = ["betty-frame", "betty-forms", "betty-data-display", "betty-states", "betty-responsive"];
  for (const name of names) {
    const built = fs.readFileSync(path.join(repoRoot, "portable", "harness", "agents", `${name}.md`), "utf8");
    for (const other of ["claude-code", "grok", "opencode"])
      assert.ok(!fs.existsSync(path.join(repoRoot, "portable", other, "agents", `${name}.md`)), `${name} is harness-only, not ${other}`);
    assert.match(built, new RegExp(`^You are ${name}, the specialist that proposes `, "m"), name);
    assert.match(built, /open question/i, `${name}: reports what it cannot settle`);
    assert.match(built, /Never approve the (frame|proposal)\./, `${name}: never approves its own proposal`);
    if (full.includes(name)) assert.ok(!built.includes(scaffold), `${name} is written in full`);
    else assert.ok(built.includes(scaffold), `${name} says it is a scaffold`);
  }
});

/**
 * barb-theme is Barb's harness-only scaffold: it judges whether each token's stated purpose matches
 * the token's use, after code's own token checks, and every finding quotes the code.
 */
test("barb-theme is built for the harness only, as a scaffold that judges token meaning with a quote per finding", () => {
  const built = fs.readFileSync(path.join(repoRoot, "portable", "harness", "agents", "barb-theme.md"), "utf8");
  for (const other of ["claude-code", "grok", "opencode"])
    assert.ok(!fs.existsSync(path.join(repoRoot, "portable", other, "agents", "barb-theme.md")), `barb-theme is harness-only, not ${other}`);
  assert.match(built, /^You are barb-theme, the specialist that checks /m);
  assert.ok(built.includes("This method is a scaffold: its steps are filled in when its harness pass is built."));
  assert.match(built, /A finding without a quote does not count\./);
  assert.match(built, /never a value/);
});

/**
 * porter-adapter's harness prompt is the porting method with the harness note: code gives the
 * reference package and every document's text in the message, and takes each step that acts.
 * Nothing of the session fragment reaches it: no tool list, no clone address, no report file.
 */
test("porter-adapter's harness prompt says the documents arrive in the message and code takes the steps that act", () => {
  const file = path.join(repoRoot, "portable", "harness", "agents", "porter-adapter.md");
  const text = fs.readFileSync(file, "utf8");
  assert.match(text, /^The input is \*\*one reference package\*\*/m, "the method body is SKILL.md's");
  assert.match(text, /adapter agent instructions document's text is in the message/);
  assert.match(text, /calls no tool, writes no file, runs no command and opens no pull request/);
  assert.match(text, /Code adds the trailer\./);
  assert.doesNotMatch(text, /https?:\/\/|git@|PORTER_REPORT|--trailer|\btools:|Task tool/, "nothing of the session fragment");
  assert.notEqual(
    frontmatter(file).description,
    frontmatter(path.join(repoRoot, "portable", "claude-code", "agents", "porter-adapter.md")).description,
    "the description comes from platform/harness.md, not the session fragment's",
  );
});

/**
 * porter-starter has a harness build only: code gives the starter package and the target adapter's
 * usage documents in the message, copies the golden starter, and takes each step that acts. Its
 * one platform file is platform/harness.md, so no other target builds it.
 */
test("porter-starter is built for the harness only, and its prompt says the documents arrive in the message and code takes the steps that act", () => {
  const file = path.join(repoRoot, "portable", "harness", "agents", "porter-starter.md");
  assert.ok(fs.existsSync(file), "the build writes portable/harness/agents/porter-starter.md");
  const text = fs.readFileSync(file, "utf8");
  assert.equal(frontmatter(file).name, "porter-starter");
  assert.match(text, /^The input is \*\*one starter package\*\*/m, "the method body is SKILL.md's");
  assert.match(text, /the target adapter's usage documents included/);
  assert.match(text, /calls no tool, writes no file, runs no command and opens no pull request/);
  assert.match(text, /Code copies the golden starter/);
  assert.match(text, /^The report is the reply to the message that asks for it\.$/m);
  assert.doesNotMatch(text, /https?:\/\/|git@|PORTER_REPORT|--trailer|\btools:|Task tool/, "nothing of a session fragment");
  for (const target of ["claude-code", "grok", "opencode"]) {
    assert.ok(
      !fs.existsSync(path.join(repoRoot, "portable", target, "agents", "porter-starter.md")),
      `porter-starter has no ${target} build`,
    );
  }
  assert.deepEqual(
    fs.readdirSync(path.join(agentDir("porter"), "subagents", "porter-starter", "platform")),
    ["harness.md"],
    "its one platform file is the harness note",
  );
});

/**
 * porter-release has a harness build only: code gives one adapter release's notes and the
 * components a prototype repo imports in the message, and parses the reply's one JSON object. The
 * prompt states the reply's fields and the four kinds word for word, because code reads them.
 */
test("porter-release is built for the harness only, and its prompt states the reply's fields and kinds", () => {
  const file = path.join(repoRoot, "portable", "harness", "agents", "porter-release.md");
  assert.ok(fs.existsSync(file), "the build writes portable/harness/agents/porter-release.md");
  const text = fs.readFileSync(file, "utf8");
  assert.equal(frontmatter(file).name, "porter-release");
  assert.match(text, /^The input is \*\*one release-notes package\*\*/m, "the method body is SKILL.md's");
  assert.match(text, /calls no tool, writes no file, runs no command and opens no pull request/);
  assert.match(text, /Score the entry's text, never the entry's heading\./);
  assert.match(text, /Never judge whether the release is safe from attack\./);
  assert.ok(
    text.includes('{ "entries": [ { "id": "e3", "plain": "...", "kind": "breaks", "breaks": 0.8, "quote": "..." } ] }'),
    "the reply's shape, as code parses it",
  );
  for (const field of ["entries", "id", "plain", "kind", "breaks", "quote"]) assert.match(text, new RegExp(`^- \`${field}\`: `, "m"), field);
  for (const kind of ["breaks", "looks", "adds", "inside"]) assert.match(text, new RegExp(`^\\| \`${kind}\` \\| `, "m"), kind);
  for (const target of ["claude-code", "grok", "opencode"]) {
    assert.ok(
      !fs.existsSync(path.join(repoRoot, "portable", target, "agents", "porter-release.md")),
      `porter-release has no ${target} build`,
    );
  }
  assert.deepEqual(
    fs.readdirSync(path.join(agentDir("porter"), "subagents", "porter-release", "platform")),
    ["harness.md"],
    "its one platform file is the harness note",
  );
});

/**
 * Stu answers questions about a project from the project's repos, and has a harness build and a
 * RecursicaChat build only. Code gives the question and numbered evidence records in the message,
 * checks every quote word for word, and adds the links and the approved or draft labels. The old
 * role, launching an app on a person's machine, has no build left.
 */
test("Stu is built for the harness and RecursicaChat only, and his prompt answers from quoted evidence and nothing else", () => {
  const file = path.join(repoRoot, "portable", "harness", "agents", "stu.md");
  assert.ok(fs.existsSync(file), "the build writes portable/harness/agents/stu.md");
  const text = fs.readFileSync(file, "utf8");
  assert.equal(frontmatter(file).name, "stu");
  assert.match(frontmatter(path.join(agentDir("stu"), "SKILL.md")).targets, /^harness, recursicachat$/);
  assert.match(text, /Stu calls no tool, reads no store and writes no file\./);
  assert.match(text, /\*\*Use only the evidence given\.\*\*/);
  assert.match(text, /\*\*Back each claim with 1 to 3 exact quotes\.\*\*/);
  assert.match(text, /never use an ellipsis/);
  assert.match(text, /\*\*Prefer approved records\.\*\*/);
  assert.match(text, /Never present a draft as settled\./);
  assert.match(text, /\*\*Return no claims when the evidence does not answer the question\.\*\*/);
  assert.doesNotMatch(text, /launch|localhost|--user|edit_log|Do not summarize the research/i, "nothing of the old role");
  for (const target of ["claude-code", "grok", "opencode"]) {
    assert.ok(!fs.existsSync(path.join(repoRoot, "portable", target, "agents", "stu.md")), `Stu has no ${target} build`);
  }
  assert.deepEqual(fs.readdirSync(path.join(agentDir("stu"), "platform")).sort(), ["harness.md", "recursicachat.md"], "the harness note and the RecursicaChat block");
  assert.deepEqual(fs.readdirSync(path.join(agentDir("stu"), "runtime")), ["recursicachat.json"], "runtime settings for RecursicaChat alone: the harness's model has no tools");
});

/**
 * Stu's harness drives him on RecursicaChat 2.0: it answers each message to @stu as Stu, and the
 * server's engine runs no turn of his. His instructions there are SKILL.md with the RecursicaChat
 * identity block, so the agent's page shows the messages people send and his method word for word,
 * and the harness prompt stays the method with the harness block.
 */
test("Stu's RecursicaChat instructions are his method with the RecursicaChat block: his messages, the same rules", () => {
  const raw = fs.readFileSync(path.join(repoRoot, "portable", "recursicachat", "agents", "stu", "INSTRUCTIONS.md"), "utf8");
  assert.ok(raw.length <= 20_000, "rc-sync's MAX_INSTRUCTIONS");
  assert.doesNotMatch(raw, /\{\{|@[A-Z0-9_]+@|<!-- platform:/, "no token and no marker: rc-sync refuses a token");
  const method = fs.readFileSync(path.join(agentDir("stu"), "SKILL.md"), "utf8").split("<!-- platform:identity -->")[1].trim();
  assert.ok(raw.includes(method), "the method follows word for word");
  const built = raw.replace(/\s+/g, " ");
  for (const m of ["@stu <question>", "@stu <record id>", "@stu"]) assert.ok(built.includes(`\`${m}\``), `the message ${m}`);
  const runtime = JSON.parse(fs.readFileSync(path.join(agentDir("stu"), "runtime", "recursicachat.json"), "utf8"));
  assert.deepEqual([runtime.autonomy, runtime.sandbox, runtime.model], ["ask", "docker", undefined]);
  assert.ok(runtime.starters.every((s) => s.startsWith("@stu")), "every starter mentions @stu, so the harness gets it");
});
