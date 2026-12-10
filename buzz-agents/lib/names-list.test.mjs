// Tests for the names list: its schema (local-redactions.schema.json), its reader (lib/names-list.mjs),
// the loader the checks use (placeholders.mjs loadLocalRedactions) and names-list.mjs's commands. Every
// name here is made up.
//
//   node --test 'buzz-agents/lib/*.test.mjs'

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  asRedactions,
  canonicalText,
  fingerprintOf,
  hasOldShape,
  loadSchema,
  parseNamesList,
  screenerEntries,
  screenerList,
  validate,
} from "./names-list.mjs";
import {
  applyRedactions,
  findLiteralLeaks,
  loadLocalRedactions,
  NamesListError,
} from "./placeholders.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "..", "scripts", "names-list.mjs");
const EXAMPLE = path.join(HERE, "..", "local-redactions.example.json");

const LIST = {
  people: {
    A: ["Jordan", "Jordan Quillfeather", "Quillfeather"],
    B: ["Robin Example-Smythe"],
  },
  clients: { acme: ["Acme Widgets", "acmewidgets.com"] },
  client_people: { acme_A: ["Morgan Fictitious", "Fictitious"] },
  vendors: { vendor_A: ["Placeholder Partners"] },
  participants: { 1: ["Casey Imaginary", "CaseyI.docx"] },
};
const ALL_SPELLINGS = Object.values(LIST).flatMap((g) =>
  Object.values(g).flat(),
);
const EMPTY = { people: {}, clients: {}, client_people: {} };

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "names-list-"));
const write = (dir, name, value) => {
  const f = path.join(dir, name);
  fs.writeFileSync(
    f,
    typeof value === "string" ? value : JSON.stringify(value),
  );
  return f;
};
const cli = (args, env = {}) =>
  spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      LOCAL_REDACTIONS_JSON: "",
      RECURSICA_NAMES_LIST: "",
      ...env,
    },
  });
const holdsNoSpelling = (text) => {
  for (const s of ALL_SPELLINGS)
    assert.ok(
      !text.toLowerCase().includes(s.toLowerCase()),
      "a spelling was printed",
    );
};
const redactionsOf = (list) => asRedactions(parseNamesList(list).entries);

describe("the schema", () => {
  it("the example file fits it", () => {
    assert.deepEqual(
      parseNamesList(JSON.parse(fs.readFileSync(EXAMPLE, "utf8"))).problems,
      [],
    );
  });

  it("uses only keywords the validator knows", () => {
    assert.deepEqual(validate(LIST, loadSchema()), []);
    assert.throws(
      () => validate({}, { ...loadSchema(), pattern: "x" }),
      /the schema uses pattern, which this validator doesn't know/,
    );
  });

  it("needs people, clients and client_people, even when empty", () => {
    assert.deepEqual(parseNamesList(EMPTY).problems, []);
    const { problems } = parseNamesList({ people: {} });
    assert.deepEqual(problems, [
      'the list needs "clients", even if empty: { }',
      'the list needs "client_people", even if empty: { }',
    ]);
  });

  it("refuses a key that doesn't fit its group, by its place, never its text", () => {
    const { problems } = parseNamesList({
      ...EMPTY,
      people: { A: ["Jordan Quillfeather"], "Robin Example-Smythe": ["Robin"] },
      vendors: { acme: ["Placeholder Partners"] },
    });
    assert.deepEqual(problems, [
      "people: key 2 doesn't fit ^[A-Z]+$",
      "vendors: key 1 doesn't fit ^vendor_[A-Z]+$",
    ]);
  });

  it("refuses a part the schema doesn't know, a comment included, by its place", () => {
    const { problems } = parseNamesList({ $comment: ["a note"], ...EMPTY });
    assert.deepEqual(problems, [
      "the list has a part, number 1, that the schema doesn't know",
    ]);
  });

  it("refuses an empty list of spellings, a short spelling and a repeated one, by number", () => {
    const { problems } = parseNamesList({
      ...EMPTY,
      people: {
        A: [],
        B: ["Jo", "Robin Example-Smythe", "Robin Example-Smythe"],
      },
    });
    assert.deepEqual(problems, [
      "people.A needs at least 1 spelling",
      "people.B: spelling 3 repeats spelling 2",
      "people.B, spelling 1 is shorter than 3 characters",
    ]);
  });

  it("refuses a client person whose client isn't in clients, saying which", () => {
    const { problems } = parseNamesList({
      ...EMPTY,
      clients: { acme: ["Acme Widgets"] },
      client_people: { other_A: ["Morgan Fictitious"] },
    });
    assert.equal(problems.length, 1);
    assert.match(
      problems[0],
      /client_people\.other_A is a person at the client "other", and clients has no "other"/,
    );
    assert.ok(!problems[0].includes("Morgan"));
  });

  it("refuses one spelling under two keys, in any casing, naming the keys alone", () => {
    const { problems } = parseNamesList({
      ...EMPTY,
      people: { B: ["Casey Imaginary"] },
      participants: { 1: ["casey imaginary"] },
    });
    assert.deepEqual(problems, [
      "participants.1, spelling 1: the same spelling as people.B (casing doesn't count)",
    ]);
  });
});

describe("what each spelling becomes", () => {
  it("is its key's replacement: Person A, the code name, Acme person A, Vendor A, Participant 1", () => {
    const out = applyRedactions(
      "Jordan Quillfeather of Acme Widgets met Morgan Fictitious, Placeholder Partners and Casey Imaginary",
      redactionsOf(LIST),
    );
    assert.equal(
      out,
      "Person A of acme met Acme person A, Vendor A and Participant 1",
    );
  });

  it("takes a code name with an underscore, cut at the last one", () => {
    const list = {
      ...EMPTY,
      clients: { acme_co: ["Acme Company"] },
      client_people: { acme_co_B: ["Morgan Fictitious"] },
    };
    assert.deepEqual(parseNamesList(list).problems, []);
    assert.equal(
      applyRedactions("Morgan Fictitious", redactionsOf(list)),
      "Acme_co person B",
    );
  });

  it("ignores case, so one spelling covers every casing", () => {
    const r = redactionsOf(LIST);
    assert.equal(
      applyRedactions("JORDAN QUILLFEATHER and acme widgets", r),
      "Person A and acme",
    );
    assert.deepEqual(findLiteralLeaks("quillfeather", r), ["Person A"]);
  });

  it("applies the longest spelling first, whatever the file's order", () => {
    // "Jordan" comes first in the file. Applied first, it would leave the surname behind.
    assert.equal(
      applyRedactions("Jordan Quillfeather", redactionsOf(LIST)),
      "Person A",
    );
  });

  it("matches a whole word, with _ and - as separators", () => {
    const r = redactionsOf({ ...EMPTY, clients: { acme: ["acmeco"] } });
    assert.deepEqual(findLiteralLeaks("notes_acmeco-team", r), ["acme"]);
    assert.deepEqual(findLiteralLeaks("theacmecompany", r), []);
  });

  it("is reported once, however many spellings match", () => {
    assert.deepEqual(
      findLiteralLeaks(
        "Jordan Quillfeather, Quillfeather, Jordan",
        redactionsOf(LIST),
      ),
      ["Person A"],
    );
  });
});

describe("the old shape", () => {
  const old = {
    manual: [
      { find: "Quillfeather", replace: "the operator", label: "operator name" },
    ],
    redactions: [
      { find: "CaseyI.docx", replace: "[transcript 1]", label: "transcript 1" },
    ],
  };

  it("is still read, in its own order and casing", () => {
    assert.ok(hasOldShape(old));
    assert.deepEqual(parseNamesList(old).problems, []);
    const r = redactionsOf(old);
    assert.equal(
      applyRedactions("Quillfeather wrote CaseyI.docx", r),
      "the operator wrote [transcript 1]",
    );
    assert.equal(applyRedactions("QUILLFEATHER", r), "QUILLFEATHER");
    assert.deepEqual(findLiteralLeaks("Quillfeather", r), ["operator name"]);
  });

  it("may hold groups of the new shape while it is converted, each checked on its own", () => {
    const both = {
      $comment: ["a note"],
      people: { A: ["Jordan Quillfeather"] },
      manual: [{ find: "Example-Smythe", label: "old entry" }],
    };
    assert.deepEqual(parseNamesList(both).problems, []);
    assert.deepEqual(
      findLiteralLeaks(
        "Jordan Quillfeather and Example-Smythe",
        redactionsOf(both),
      ),
      ["Person A", "old entry"],
    );
    assert.deepEqual(
      parseNamesList({ ...both, people: { a: ["Jordan Quillfeather"] } })
        .problems,
      ["people: key 1 doesn't fit ^[A-Z]+$"],
    );
  });
});

describe("copies", () => {
  it("get the same fingerprint for the same spellings in any layout", async () => {
    const a = await fingerprintOf(parseNamesList(LIST).entries);
    const reordered = Object.fromEntries(Object.entries(LIST).reverse());
    const b = await fingerprintOf(
      parseNamesList(JSON.parse(canonicalText(reordered))).entries,
    );
    assert.equal(a.id, b.id);
    assert.equal(a.total, ALL_SPELLINGS.length);
    const c = await fingerprintOf(
      parseNamesList({ ...LIST, clients: { acme: ["Acme Widgets"] } }).entries,
    );
    assert.notEqual(a.id, c.id);
  });

  it("give a sealed environment's screener Border's people, its own client and that client's people alone", () => {
    const list = {
      ...LIST,
      clients: { ...LIST.clients, globex: ["Globex Holdings"] },
      client_people: { ...LIST.client_people, globex_A: ["Riley Madeup"] },
      manual: [{ find: "Example-Smythe", label: "old entry" }],
    };
    const { entries, leftOut } = screenerEntries(
      parseNamesList(list).entries,
      "acme",
    );
    assert.deepEqual(entries.map((e) => e.find).sort(), [
      "Acme Widgets",
      "Fictitious",
      "Jordan",
      "Jordan Quillfeather",
      "Morgan Fictitious",
      "Quillfeather",
      "Robin Example-Smythe",
      "acmewidgets.com",
    ]);
    assert.deepEqual(leftOut, {
      clients: 1,
      client_people: 1,
      vendors: 1,
      participants: 2,
      old: 1,
    });
  });

  it("refuse a screener for an environment whose client isn't in the list", () => {
    assert.throws(
      () => screenerEntries(parseNamesList(LIST).entries, "initech"),
      /clients has no "initech"/,
    );
  });

  it("give a screener the spellings of 1 to 3 words, and count the rest", () => {
    const s = screenerList(
      parseNamesList({
        ...EMPTY,
        people: { A: ["Jordan Quillfeather", "Jordan Lee Quill Feather"] },
      }).entries,
    );
    assert.equal(s.text, "Jordan Quillfeather\n");
    assert.equal(s.skipped, 1);
  });
});

describe("the loader the checks use", () => {
  it("reads a list that fits the schema", () => {
    const f = write(tmp(), "list.json", LIST);
    assert.deepEqual(
      findLiteralLeaks("met acme widgets", loadLocalRedactions(f)),
      ["acme"],
    );
  });

  it("refuses a list that doesn't fit, naming keys, never a spelling", () => {
    const f = write(tmp(), "list.json", {
      ...LIST,
      client_people: { other_A: ["Morgan Fictitious"] },
    });
    assert.throws(
      () => loadLocalRedactions(f),
      (e) => {
        assert.ok(e instanceof NamesListError);
        assert.match(
          e.message,
          /doesn't fit buzz-agents\/local-redactions\.schema\.json/,
        );
        holdsNoSpelling(e.message);
        return true;
      },
    );
  });

  it("refuses a file that isn't JSON, without quoting it", () => {
    const f = write(tmp(), "list.json", "{ Jordan Quillfeather");
    assert.throws(
      () => loadLocalRedactions(f),
      (e) => e instanceof NamesListError && !e.message.includes("Quillfeather"),
    );
  });

  it("reads nothing from a missing file", () => {
    assert.deepEqual(loadLocalRedactions(path.join(tmp(), "none.json")), []);
  });
});

describe("names-list.mjs", () => {
  it("check prints replacements and counts, never a spelling", () => {
    const r = cli(["check", write(tmp(), "list.json", LIST)]);
    assert.equal(r.status, 0, r.stderr);
    for (const line of [
      "Person A: 3 spellings",
      "acme: 2 spellings",
      "Acme person A: 2 spellings",
      "Vendor A: 1 spelling",
      "Participant 1: 2 spellings",
    ])
      assert.ok(r.stdout.includes(line), line);
    assert.match(r.stdout, /fingerprint [0-9a-f]{16}/);
    holdsNoSpelling(r.stdout + r.stderr);
  });

  it("runs when started through a link to the kit, as root starts /opt/recursica-kit/current", () => {
    const links = tmp();
    fs.symlinkSync(path.resolve(HERE, "..", ".."), path.join(links, "current"));
    const r = spawnSync(
      process.execPath,
      [
        path.join(links, "current", "buzz-agents", "scripts", "names-list.mjs"),
        "check",
        write(tmp(), "list.json", LIST),
      ],
      {
        encoding: "utf8",
        cwd: "/",
        env: {
          ...process.env,
          LOCAL_REDACTIONS_JSON: "",
          RECURSICA_NAMES_LIST: "",
        },
      },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^the list: \d+ spellings/m);
  });

  it("check fails on a list that doesn't fit, naming no spelling", () => {
    const r = cli([
      "check",
      write(tmp(), "list.json", {
        ...EMPTY,
        people: { A: ["Jordan Quillfeather"], B: ["jordan quillfeather"] },
      }),
    ]);
    assert.equal(r.status, 1);
    assert.match(
      r.stderr,
      /people\.B, spelling 1: the same spelling as people\.A/,
    );
    holdsNoSpelling(r.stdout + r.stderr);
  });

  it("check refuses a file that isn't JSON, without quoting it", () => {
    const r = cli([
      "check",
      write(tmp(), "list.json", "{ Jordan Quillfeather"),
    ]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /isn't JSON/);
    holdsNoSpelling(r.stderr);
  });

  it("fingerprint reads the secret in CI, and fails when it doesn't fit, with a count alone", () => {
    const f = write(tmp(), "list.json", LIST);
    const fromFile = cli(["fingerprint", f]).stdout.match(
      /fingerprint ([0-9a-f]{16})/,
    )[1];
    const fromSecret = cli(["fingerprint"], {
      LOCAL_REDACTIONS_JSON: canonicalText(LIST),
    });
    assert.equal(fromSecret.status, 0);
    assert.match(
      fromSecret.stdout,
      new RegExp(
        `fingerprint ${fromFile} \\(the LOCAL_REDACTIONS_JSON secret\\)`,
      ),
    );
    const bad = cli(["fingerprint"], {
      LOCAL_REDACTIONS_JSON: JSON.stringify({ people: LIST.people }),
    });
    assert.equal(bad.status, 1);
    assert.match(
      bad.stderr,
      /doesn't fit buzz-agents\/local-redactions\.schema\.json: 2 problem\(s\)/,
    );
    holdsNoSpelling(fromSecret.stdout + bad.stdout + bad.stderr);
  });

  it("split writes the list as every copy holds it, and each environment's screener names", () => {
    const dir = tmp();
    const out = path.join(dir, "out");
    fs.mkdirSync(out);
    const r = cli(["split", write(dir, "list.json", LIST), out, "acme"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(
      fs.readFileSync(path.join(out, "list.json"), "utf8"),
      canonicalText(LIST),
    );
    assert.equal(fs.statSync(path.join(out, "list.json")).mode & 0o777, 0o600);
    // People 4, acme 2, acme's people 2: no vendor and no participant.
    assert.equal(
      fs
        .readFileSync(path.join(out, "acme-names.txt"), "utf8")
        .trim()
        .split("\n").length,
      8,
    );
    assert.equal(
      fs.statSync(path.join(out, "acme-names.txt")).mode & 0o777,
      0o600,
    );
    assert.match(
      r.stdout,
      /acme: 8 name\(s\) for its screener; left out: .*vendors 1/,
    );
    holdsNoSpelling(r.stdout + r.stderr);
  });

  it("split writes nothing when an environment has no client of its own", () => {
    const dir = tmp();
    const out = path.join(dir, "out");
    fs.mkdirSync(out);
    const r = cli([
      "split",
      write(dir, "list.json", LIST),
      out,
      "acme",
      "initech",
    ]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /clients has no "initech"/);
    assert.deepEqual(fs.readdirSync(out), []);
  });

  it("split refuses a folder that isn't empty", () => {
    const dir = tmp();
    write(dir, "stray", "x");
    assert.equal(
      cli(["split", write(tmp(), "list.json", LIST), dir]).status,
      1,
    );
  });

  it("sync stops before the Studio when gh fails", async () => {
    const { main } = await import("../scripts/names-list.mjs");
    const calls = [];
    const code = await main(["sync", write(tmp(), "list.json", LIST)], {
      say: () => {},
      run: (cmd, args) => (calls.push([cmd, args]), { status: 1 }),
    });
    assert.equal(code, 1);
    assert.deepEqual(
      calls.map((c) => c[0]),
      ["gh"],
    );
    assert.deepEqual(calls[0][1].slice(0, 7), [
      "secret",
      "set",
      "LOCAL_REDACTIONS_JSON",
      "--org",
      "borderux",
      "--visibility",
      "selected",
    ]);
    assert.equal(
      calls[0][1][8],
      "recursica-knowledge,recursica-agent-stacks,recursica-sample-data",
    );
  });

  it("sync refuses an environment with no client of its own before any copy changes", async () => {
    const { main } = await import("../scripts/names-list.mjs");
    const calls = [];
    const code = await main(
      ["sync", write(tmp(), "list.json", LIST), "--environment", "initech"],
      {
        say: () => {},
        run: (cmd, args) => (calls.push([cmd, args]), { status: 0 }),
      },
    );
    assert.equal(code, 1);
    assert.deepEqual(calls, []);
  });

  it("sync --no-secret leaves the org secret alone and makes the Studio's copies", async () => {
    const { main } = await import("../scripts/names-list.mjs");
    const calls = [];
    const code = await main(
      [
        "sync",
        write(tmp(), "list.json", LIST),
        "--no-secret",
        "--environment",
        "acme",
      ],
      {
        say: () => {},
        run: (cmd, args) => (calls.push([cmd, args]), { status: 0 }),
      },
    );
    assert.equal(code, 0);
    assert.deepEqual(
      calls.map((c) => c[0]),
      ["sudo"],
    );
  });

  it("sync sets the secret, then runs root's copy of the install with sudo", async () => {
    const { main } = await import("../scripts/names-list.mjs");
    const calls = [];
    const code = await main(
      ["sync", write(tmp(), "list.json", LIST), "--environment", "acme"],
      {
        say: () => {},
        run: (cmd, args, opts) => (
          calls.push([cmd, args, opts]), { status: 0 }
        ),
      },
    );
    assert.equal(code, 0);
    assert.equal(calls[0][2].input, canonicalText(LIST));
    assert.deepEqual(calls[1].slice(0, 2), [
      "sudo",
      [
        "/opt/recursica-kit/current/circlechat/kit/names-list-install.sh",
        "acme",
      ],
    ]);
  });
});
