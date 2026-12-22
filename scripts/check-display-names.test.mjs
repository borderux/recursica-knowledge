import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isCurrent, namesMarkdown, readNames } from "./agent-names.mjs";
import { entryProblems, foldersOf, problems } from "./check-display-names.mjs";

const WRITER = { id: "letter-writer", was: "writer", name: "Ada", job: "Letter writer", what: "Writes letters" };
const LABELER = { id: "line-labeler", was: "labeler", name: "Bo", job: "Line labeler", of: "letter-writer", what: "Labels lines" };
const FORMS = { id: "letter-writer/forms", was: "writer-forms", name: null, job: null, of: "letter-writer", what: "Plans forms" };
const READER = { id: "request-reader", was: "reader", name: "Cy", job: null, what: "Reads requests" };
const ALL = [WRITER, LABELER, FORMS, READER];
const RUN = { name: "Ada", job: "Letter writer" };

// A repository with names.json, its NAMES.md, and folders: { <agent folder>: { name, run, subs: { <folder>: id or null } } }.
function repo(folders, { entries = ALL, md = namesMarkdown(entries) } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-names-"));
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  put("agents/names.json", JSON.stringify({ agents: entries }));
  put("agents/NAMES.md", md);
  for (const [folder, { name, run, subs = {} }] of Object.entries(folders)) {
    put(`agents/${folder}/SKILL.md`, `---\nname: ${name ?? folder}\ndescription: x\n---\n`);
    if (run) put(`agents/${folder}/runtime/recursicachat.json`, JSON.stringify(run));
    for (const [s, id] of Object.entries(subs)) put(`agents/${folder}/subagents/${s}/SKILL.md`, `---\n${id ? `id: ${id}\n` : ""}<!-- platform:front-matter -->\n---\n`);
  }
  return root;
}
const OLD = { writer: { run: RUN, subs: { labeler: null, "writer-forms": null } }, reader: {} };

test("folders named by the old ID pass, and so do folders named by the new one", () => {
  assert.deepEqual(problems(repo(OLD)), []);
  assert.deepEqual(problems(repo({ "letter-writer": { name: "writer", run: RUN, subs: { "line-labeler": "labeler", forms: "writer-forms" } }, "request-reader": { name: "reader" } })), [], "the folders moved, the old IDs kept");
  assert.deepEqual(problems(repo({ "letter-writer": { run: RUN, subs: { "line-labeler": null, forms: null } }, "request-reader": {} })), [], "everything moved");
});

test("a folder named any other way fails, with the folders it may have", () => {
  assert.deepEqual(problems(repo({ "letter-writer-ada": { name: "writer", ...OLD.writer }, reader: {} })), [
    "agents/letter-writer-ada/: the folder of `letter-writer` is letter-writer/ or writer/",
  ]);
});

test("the runtime file's name and job are names.json's", () => {
  const at = "agents/writer/runtime/recursicachat.json";
  assert.deepEqual(problems(repo({ ...OLD, writer: { ...OLD.writer, run: { name: "Old", job: "Letter writer" } } })), [`${at}: "name" is "Old", and agents/names.json says "Ada"`]);
  assert.deepEqual(problems(repo({ ...OLD, writer: { ...OLD.writer, run: { name: "Ada" } } })), [`${at}: "job" is missing, and agents/names.json says "Letter writer"`]);
});

test("an agent or helper with no entry fails, and so does an entry with no folder", () => {
  assert.deepEqual(problems(repo({ ...OLD, stranger: {} })), ["agents/stranger/: agents/names.json has no agent `stranger`"]);
  assert.deepEqual(problems(repo({ ...OLD, writer: { run: RUN, subs: { other: null, "writer-forms": null } } })), [
    "agents/writer/subagents/other/: agents/names.json has no helper `other` of `letter-writer`",
    "agents/names.json: `line-labeler` has no folder here",
  ]);
  assert.deepEqual(problems(repo({ writer: OLD.writer, reader: { subs: { labeler: null } } })), ["agents/reader/subagents/labeler/: agents/names.json has no helper `labeler` of `request-reader`"], "a helper belongs to its own agent");
});

test("a NAMES.md that names.json doesn't build fails", () => {
  assert.deepEqual(problems(repo(OLD, { md: "# Edited by hand\n" })), ["agents/NAMES.md: not what agents/names.json builds. Run `npm run agents:names`"]);
});

test("names.json: no ID, old ID or Name twice, and each field in its shape", () => {
  assert.deepEqual(entryProblems(ALL), []);
  const one = (e) => entryProblems([WRITER, e]).map((l) => l.replace(/^agents\/names\.json: /, ""));
  assert.deepEqual(one({ ...READER, name: "ADA" }), ['request-reader: "name" is "ADA", and so is letter-writer\'s'], "in any casing");
  assert.deepEqual(one({ ...READER, was: "writer" }), ['request-reader: "was" is "writer", and so is letter-writer\'s']);
  assert.deepEqual(one({ ...READER, of: "nobody" }), ['request-reader: "of" is "nobody", which is no agent\'s ID']);
  assert.deepEqual(one({ ...FORMS, id: "reader/forms" }), ['reader/forms: the part before the slash must be its "of"']);
  assert.equal(one({ ...READER, id: "Request Reader" }).length, 1);
  assert.deepEqual(one({ ...READER, name: undefined }), ['request-reader: "name" must be text, or null where there is none']);
  assert.deepEqual(one({ ...READER, handle: "x" }), ['request-reader: "handle" is not a field of names.json']);
});

test("NAMES.md lists each entry once, in the section for its kind", () => {
  const md = namesMarkdown(ALL);
  const section = (h) => md.split(`\n## ${h}\n`)[1].split("\n## ")[0];
  assert.match(section("Agents people talk to"), /\| `letter-writer` \| Ada \| Letter writer \| `writer` \| Writes letters \|/);
  assert.match(section("The letter writer's helpers"), /\| `line-labeler` \| Bo \|/);
  assert.match(section("Steps with a name and no job"), /\| `request-reader` \| Cy \| `reader` \|/);
  assert.match(section("Helpers with no name"), /\| `letter-writer\/forms` \| `writer-forms` \| Plans forms \|/);
  for (const e of ALL) assert.equal(md.split(`| \`${e.id}\` |`).length, 2, e.id);
});

test("foldersOf: the ID's last part, then today's folder", () => {
  assert.deepEqual(foldersOf(FORMS), ["forms", "writer-forms"]);
  assert.deepEqual(foldersOf({ id: "research-analyst", was: "claire" }), ["research-analyst", "research-analyst-claire"]);
});

test("the repository matches agents/names.json", () => {
  assert.deepEqual(problems(), []);
  assert.ok(isCurrent());
  assert.equal(readNames().length, 38);
});
