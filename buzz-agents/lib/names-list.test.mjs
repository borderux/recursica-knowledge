// Tests for the names list's format (lib/names-list.mjs), the loader the checks use
// (placeholders.mjs loadLocalRedactions) and names-list.mjs's commands. Every name here is made up.
//
//   node --test 'buzz-agents/lib/*.test.mjs'

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { asRedactions, canonicalText, fingerprintOf, hasOldShape, parseNamesList, screenerList } from "./names-list.mjs";
import { applyRedactions, findLiteralLeaks, loadLocalRedactions } from "./placeholders.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "scripts", "names-list.mjs");

const LIST = {
  people: { A: ["Jordan", "Jordan Quillfeather", "Quillfeather"], B: ["Robin Example-Smythe"] },
  clients: { acme: ["Acme Widgets", "acmewidgets.com"] },
  client_people: { acme_A: ["Morgan Fictitious", "Fictitious"] },
  participants: { 1: ["Casey Imaginary", "CaseyI.docx"] },
};
const ALL_SPELLINGS = Object.values(LIST).flatMap((g) => Object.values(g).flat());

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "names-list-"));
const write = (dir, name, value) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, typeof value === "string" ? value : JSON.stringify(value));
  return f;
};
const cli = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, LOCAL_REDACTIONS_JSON: "", RECURSICA_NAMES_LIST: "", ...env } });
const holdsNoSpelling = (text) => {
  for (const s of ALL_SPELLINGS) assert.ok(!text.toLowerCase().includes(s.toLowerCase()), "a spelling was printed");
};

describe("the names list's format", () => {
  it("makes each spelling its key: Person A, the client's code name, Participant 1", () => {
    const { problems, entries } = parseNamesList(LIST);
    assert.deepEqual(problems, []);
    const out = applyRedactions("Jordan Quillfeather of Acme Widgets met Casey Imaginary; see acmewidgets.com", asRedactions(entries));
    assert.equal(out, "Person A of acme met Participant 1; see acme");
  });

  it("names a person at a client after the client: acme_A is Acme person A", () => {
    const r = asRedactions(parseNamesList(LIST).entries);
    assert.equal(applyRedactions("MORGAN FICTITIOUS of Acme Widgets", r), "Acme person A of acme");
    assert.deepEqual(findLiteralLeaks("fictitious", r), ["Acme person A"]);
  });

  it("refuses a client person whose client isn't in clients, saying which", () => {
    const { problems } = parseNamesList({ clients: { acme: ["Acme Widgets"] }, client_people: { other_A: ["Morgan Fictitious"] } });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /client_people: other_A is a person at the client "other", and clients has no "other"/);
    assert.ok(!problems[0].includes("Morgan"));
  });

  it("refuses a client person's key without the code name and a letter", () => {
    const { problems } = parseNamesList({ clients: { acme: ["Acme Widgets"] }, client_people: { acme: ["Morgan Fictitious"], acme_a: ["Robin Fictitious"] } });
    assert.equal(problems.length, 2);
    assert.match(problems[0], /client_people: key 1 must be the client's code name, an underscore and a capital letter/);
  });

  it("ignores case, so one spelling covers every casing", () => {
    const r = asRedactions(parseNamesList(LIST).entries);
    assert.equal(applyRedactions("JORDAN QUILLFEATHER and acme widgets", r), "Person A and acme");
    assert.deepEqual(findLiteralLeaks("quillfeather", r), ["Person A"]);
  });

  it("applies the longest spelling first, whatever the file's order", () => {
    // "Jordan" comes first in the file. Applied first, it would leave the surname behind.
    const r = asRedactions(parseNamesList(LIST).entries);
    assert.equal(applyRedactions("Jordan Quillfeather", r), "Person A");
  });

  it("matches a whole word, with _ and - as separators", () => {
    const r = asRedactions(parseNamesList({ clients: { acme: ["acmeco"] } }).entries);
    assert.deepEqual(findLiteralLeaks("notes_acmeco-team", r), ["acme"]);
    assert.deepEqual(findLiteralLeaks("theacmecompany", r), []);
  });

  it("reports each label once, however many spellings match", () => {
    assert.deepEqual(findLiteralLeaks("Jordan Quillfeather, Quillfeather, Jordan", asRedactions(parseNamesList(LIST).entries)), ["Person A"]);
  });

  it("refuses a short spelling, a bad key and a repeated spelling, naming none of them", () => {
    const { problems } = parseNamesList({
      people: { A: ["Jo"], a: ["Robin Example-Smythe"], B: ["Casey Imaginary"] },
      clients: { "Acme Widgets": ["acmewidgets.com"] },
      participants: { 1: ["casey imaginary"] },
      extra: {},
    });
    assert.equal(problems.length, 5);
    assert.match(problems.join("\n"), /Person A, spelling 1: a spelling is text of 3 characters or more/);
    assert.match(problems.join("\n"), /Participant 1, spelling 1: the same spelling as Person B, spelling 1/);
    assert.ok(!problems.join("\n").includes("Acme Widgets"), "a key was printed");
    holdsNoSpelling(problems.join("\n"));
  });

  it("still reads the old shape, in its own order and casing", () => {
    const old = { manual: [{ find: "Quillfeather", replace: "the operator", label: "operator name" }], redactions: [{ find: "CaseyI.docx", replace: "[transcript 1]", label: "transcript 1" }] };
    assert.ok(hasOldShape(old));
    const r = asRedactions(parseNamesList(old).entries);
    assert.equal(applyRedactions("Quillfeather wrote CaseyI.docx", r), "the operator wrote [transcript 1]");
    assert.equal(applyRedactions("QUILLFEATHER", r), "QUILLFEATHER");
    assert.deepEqual(findLiteralLeaks("Quillfeather", r), ["operator name"]);
  });

  it("reads a file that holds both shapes while it is converted", () => {
    const both = { people: { A: ["Jordan Quillfeather"] }, manual: [{ find: "Example-Smythe", label: "old entry" }] };
    const { problems, entries } = parseNamesList(both);
    assert.deepEqual(problems, []);
    assert.deepEqual(findLiteralLeaks("Jordan Quillfeather and Example-Smythe", asRedactions(entries)), ["Person A", "old entry"]);
  });

  it("gives the same fingerprint for the same spellings in any layout", async () => {
    const a = await fingerprintOf(parseNamesList(LIST).entries);
    const reordered = { participants: LIST.participants, client_people: LIST.client_people, clients: LIST.clients, people: LIST.people };
    const b = await fingerprintOf(parseNamesList(JSON.parse(canonicalText(reordered))).entries);
    assert.equal(a.id, b.id);
    assert.equal(a.total, ALL_SPELLINGS.length);
    const c = await fingerprintOf(parseNamesList({ ...LIST, clients: { acme: ["Acme Widgets"] } }).entries);
    assert.notEqual(a.id, c.id);
  });

  it("gives a screener the spellings of 1 to 3 words, and counts the rest", () => {
    const s = screenerList(parseNamesList({ people: { A: ["Jordan Quillfeather", "Jordan Lee Quill Feather"] } }).entries);
    assert.equal(s.text, "Jordan Quillfeather\n");
    assert.equal(s.skipped, 1);
  });
});

describe("the loader the checks use", () => {
  it("reads the new shape from a file", () => {
    const f = write(tmp(), "list.json", LIST);
    assert.deepEqual(findLiteralLeaks("met acme widgets", loadLocalRedactions(f)), ["acme"]);
  });

  it("reads nothing from a missing file", () => {
    assert.deepEqual(loadLocalRedactions(path.join(tmp(), "none.json")), []);
  });
});

describe("names-list.mjs", () => {
  it("check prints keys and counts, never a spelling", () => {
    const r = cli(["check", write(tmp(), "list.json", LIST)]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Person A: 3 spellings/);
    assert.match(r.stdout, /acme: 2 spellings/);
    assert.match(r.stdout, /Acme person A: 2 spellings/);
    assert.match(r.stdout, /fingerprint [0-9a-f]{16}/);
    holdsNoSpelling(r.stdout + r.stderr);
  });

  it("check fails on a problem, naming no spelling", () => {
    const r = cli(["check", write(tmp(), "list.json", { people: { A: ["Jordan Quillfeather", "jordan quillfeather"] } })]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Person A, spelling 2: the same spelling as Person A, spelling 1/);
    holdsNoSpelling(r.stdout + r.stderr);
  });

  it("check refuses a file that isn't JSON, without quoting it", () => {
    const r = cli(["check", write(tmp(), "list.json", "{ Jordan Quillfeather")]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /isn't JSON/);
    holdsNoSpelling(r.stderr);
  });

  it("fingerprint reads the secret in CI, and says when there is none", () => {
    const f = write(tmp(), "list.json", LIST);
    const fromFile = cli(["fingerprint", f]).stdout.match(/fingerprint ([0-9a-f]{16})/)[1];
    const fromSecret = cli(["fingerprint"], { LOCAL_REDACTIONS_JSON: canonicalText(LIST) });
    assert.match(fromSecret.stdout, new RegExp(`fingerprint ${fromFile} \\(the LOCAL_REDACTIONS_JSON secret\\)`));
    holdsNoSpelling(fromSecret.stdout);
  });

  it("split writes the list as every copy holds it, and the screener's names", () => {
    const dir = tmp();
    const out = path.join(dir, "out");
    fs.mkdirSync(out);
    const r = cli(["split", write(dir, "list.json", { $comment: ["a note"], ...LIST }), out]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.readFileSync(path.join(out, "list.json"), "utf8"), canonicalText(LIST));
    assert.equal(fs.statSync(path.join(out, "list.json")).mode & 0o777, 0o600);
    assert.equal(fs.readFileSync(path.join(out, "screener.txt"), "utf8").trim().split("\n").length, ALL_SPELLINGS.length);
  });

  it("split refuses a folder that isn't empty", () => {
    const dir = tmp();
    write(dir, "stray", "x");
    assert.equal(cli(["split", write(tmp(), "list.json", LIST), dir]).status, 1);
  });

  it("sync stops before the Studio when gh fails", async () => {
    const { main } = await import("../scripts/names-list.mjs");
    const calls = [];
    const said = [];
    const code = await main(["sync", write(tmp(), "list.json", LIST)], { say: (l) => said.push(l), run: (cmd, args) => (calls.push([cmd, args]), { status: 1 }) });
    assert.equal(code, 1);
    assert.deepEqual(calls.map((c) => c[0]), ["gh"]);
    assert.deepEqual(calls[0][1].slice(0, 7), ["secret", "set", "LOCAL_REDACTIONS_JSON", "--org", "borderux", "--visibility", "selected"]);
    assert.equal(calls[0][1][8], "recursica-knowledge,recursica-agent-stacks");
  });

  it("sync sets the secret, then runs root's copy of the install with sudo", async () => {
    const { main } = await import("../scripts/names-list.mjs");
    const calls = [];
    const code = await main(["sync", write(tmp(), "list.json", LIST), "--environment", "acme"], { say: () => {}, run: (cmd, args, opts) => (calls.push([cmd, args, opts]), { status: 0 }) });
    assert.equal(code, 0);
    assert.equal(calls[0][2].input, canonicalText(LIST));
    assert.deepEqual(calls[1].slice(0, 2), ["sudo", ["/opt/recursica-kit/current/circlechat/kit/names-list-install.sh", "acme"]]);
  });
});
