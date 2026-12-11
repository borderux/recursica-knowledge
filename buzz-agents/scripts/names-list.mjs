#!/usr/bin/env node
/**
 * The names list: one source file its owner holds, and the copies made from it.
 * buzz-agents/NAMES-LIST.md says what goes in the list and where each copy lives; lib/names-list.mjs
 * reads it.
 *
 *   node buzz-agents/scripts/names-list.mjs check <source>
 *       Checks the source against buzz-agents/local-redactions.schema.json, and prints what it holds,
 *       by key and count. Never prints a spelling.
 *   node buzz-agents/scripts/names-list.mjs fingerprint [<file>]
 *       Prints the list's counts and fingerprint, so two copies can be compared without showing
 *       either, and fails when the list doesn't fit local-redactions.schema.json. With no file: the
 *       LOCAL_REDACTIONS_JSON variable when set (CI), else the list the names checker reads here.
 *   node buzz-agents/scripts/names-list.mjs sync <source> [--org <org>] [--repos <a,b>] [--environment <env>]... [--no-secret] [--no-studio]
 *       Checks the source and that each environment named has its own client, then:
 *         1. unless --no-secret, sets the org secret LOCAL_REDACTIONS_JSON to the list, for the named
 *            repos only (gh secret set --org; the token needs admin:org);
 *         2. unless --no-studio, runs root's copy of the cluster kit's circlechat/kit/names-list-install.sh
 *            (from the private borderux/recursica-cluster) with sudo,
 *            the source on its standard input: the Studio's file and each environment's screener list.
 *       Prints the fingerprint each copy must show. The source is read, never copied anywhere else.
 *   node buzz-agents/scripts/names-list.mjs split <source> <out folder> [<env>...]
 *       For names-list-install.sh, run by root: writes list.json (the list as every copy holds it) and,
 *       for each environment named, <env>-names.txt (what its screener reads: Border's people, its own
 *       client and that client's people, lib/names-list.mjs screenerEntries), each mode 600, into an
 *       empty folder. Writes nothing when an environment has no client of its own.
 *
 * Exit: 0 done, 1 a problem with the list or a step, 2 a wrong command.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  canonicalText,
  fingerprintOf,
  GROUPS,
  hasOldShape,
  parseNamesList,
  REPLACEMENT,
  screenerEntries,
  screenerList,
} from "../lib/names-list.mjs";

/** The org secret's name, read by each repo's CI. */
export const SECRET = "LOCAL_REDACTIONS_JSON";
export const SECRET_ORG = "borderux";
/** The repos whose CI reads the secret. */
export const SECRET_REPOS = [
  "recursica-knowledge",
  "recursica-agent-stacks",
  "recursica-sample-data",
];
/** Root's copy of the kit on the Studio: sudo runs only that. */
export const ROOT_KIT = "/opt/recursica-kit/current";
const ENV_NAME = /^[a-z][a-z0-9]{1,11}$/;

function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    throw new Error(`can't read ${file} (${e.code ?? "unreadable"})`);
  }
  try {
    return JSON.parse(text);
  } catch {
    // The parser's message can quote the text, so it is never printed.
    throw new Error(`${file} isn't JSON`);
  }
}

function parsed(raw) {
  const { problems, entries } = parseNamesList(raw);
  if (problems.length)
    throw new Error(
      `the list has ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
  return entries;
}

const describeCounts = (f) =>
  `${f.total} spelling${f.total === 1 ? "" : "s"} (${Object.entries(f.counts)
    .map(([k, v]) => `${k === "old" ? "old shape" : k} ${v}`)
    .join(", ")}), fingerprint ${f.id}`;

function describe(raw, entries, say) {
  for (const group of GROUPS) {
    const keys = Object.keys(raw?.[group] ?? {});
    if (!keys.length) continue;
    say(`${group}: ${keys.length}`);
    for (const k of keys)
      say(
        `  ${REPLACEMENT[group](k)}: ${raw[group][k].length} spelling${raw[group][k].length === 1 ? "" : "s"}`,
      );
  }
  if (hasOldShape(raw))
    say(
      `old shape: ${entries.filter((e) => e.kind === "old").length} entries, still read. Move each into people or clients, then delete manual and redactions`,
    );
  // A screener per client, as an environment with that code name would get it.
  for (const code of Object.keys(raw?.clients ?? {})) {
    const s = screenerList(screenerEntries(entries, code).entries);
    say(
      `a sealed environment named ${code}: its screener reads ${s.count}${s.skipped ? ` (${s.skipped} longer than 3 words left out)` : ""}`,
    );
  }
}

const usage = () => {
  console.error(
    "usage: names-list.mjs check <source> | fingerprint [<file>] | sync <source> [--org <org>] [--repos <a,b>] [--environment <env>]... [--no-secret] [--no-studio] | split <source> <out folder> [<env>...]",
  );
  return 2;
};

export async function main(
  argv = process.argv.slice(2),
  { env = process.env, say = (l) => console.log(l), run = spawnSync } = {},
) {
  const [cmd, ...rest] = argv;
  try {
    if (cmd === "check") {
      if (rest.length !== 1) return usage();
      const raw = readJson(rest[0]);
      const entries = parsed(raw);
      describe(raw, entries, say);
      say(`the list: ${describeCounts(await fingerprintOf(entries))}`);
      return 0;
    }
    if (cmd === "fingerprint") {
      if (rest.length > 1) return usage();
      let raw;
      let from;
      if (rest[0]) [raw, from] = [readJson(rest[0]), rest[0]];
      else if (env[SECRET]) {
        try {
          raw = JSON.parse(env[SECRET]);
        } catch {
          throw new Error(`the ${SECRET} secret isn't JSON`);
        }
        from = `the ${SECRET} secret`;
      } else {
        // placeholders.mjs runs git at import to find the main worktree, so it loads only here.
        const { localRedactionsPath } = await import("../lib/placeholders.mjs");
        if (!fs.existsSync(localRedactionsPath)) {
          say(
            "names list: none here, so client and person names are not checked",
          );
          return 0;
        }
        [raw, from] = [readJson(localRedactionsPath), localRedactionsPath];
      }
      // CI runs this on the secret: a copy that doesn't fit the schema fails the run, with a count of its
      // problems alone, since a CI log may be public. names-list.mjs check says which, where the list is.
      const { problems, entries } = parseNamesList(raw);
      say(
        `names list: ${describeCounts(await fingerprintOf(entries))} (${from})`,
      );
      if (problems.length) {
        console.error(
          `names-list: ${from} doesn't fit buzz-agents/local-redactions.schema.json: ${problems.length} problem(s). Run names-list.mjs check on the source.`,
        );
        return 1;
      }
      return 0;
    }
    if (cmd === "split") {
      if (rest.length < 2) return usage();
      const [source, out, ...environments] = rest;
      const raw = readJson(source);
      const entries = parsed(raw);
      if (!fs.statSync(out).isDirectory() || fs.readdirSync(out).length)
        throw new Error(`${out} must be an empty folder`);
      for (const e of environments)
        if (!ENV_NAME.test(e)) throw new Error(`${e} is no environment's name`);
      // Every screener's list is worked out before any file is written, so a refusal writes nothing.
      const screeners = environments.map((e) => {
        const { entries: own, leftOut } = screenerEntries(entries, e);
        return { e, list: screenerList(own), leftOut };
      });
      fs.writeFileSync(path.join(out, "list.json"), canonicalText(raw), {
        mode: 0o600,
        flag: "wx",
      });
      for (const { e, list, leftOut } of screeners) {
        fs.writeFileSync(path.join(out, `${e}-names.txt`), list.text, {
          mode: 0o600,
          flag: "wx",
        });
        const out_ = Object.entries(leftOut).map(([k, n]) => `${k} ${n}`);
        say(
          `${e}: ${list.count} name(s) for its screener${out_.length ? `; left out: ${out_.join(", ")}` : ""}`,
        );
      }
      return 0;
    }
    if (cmd === "sync") {
      const file = rest[0];
      if (!file || file.startsWith("--")) return usage();
      let org = SECRET_ORG;
      let repos = SECRET_REPOS;
      let studio = true;
      let secret = true;
      const envs = [];
      for (let i = 1; i < rest.length; i++) {
        if (rest[i] === "--org" && rest[i + 1]) org = rest[++i];
        else if (rest[i] === "--repos" && rest[i + 1])
          repos = rest[++i].split(",").filter(Boolean);
        else if (
          rest[i] === "--environment" &&
          ENV_NAME.test(rest[i + 1] ?? "")
        )
          envs.push(rest[++i]);
        else if (rest[i] === "--no-studio") studio = false;
        else if (rest[i] === "--no-secret") secret = false;
        else return usage();
      }
      const raw = readJson(file);
      const entries = parsed(raw);
      describe(raw, entries, say);
      // Each named environment's screener needs its own client: refused here, before any copy changes.
      for (const e of envs) screenerEntries(entries, e);
      const f = await fingerprintOf(entries);
      if (secret) {
        say(
          `1. the org secret ${SECRET} on ${org}, for ${repos.length > 1 ? `${repos.slice(0, -1).join(", ")} and ${repos.at(-1)}` : repos[0]} only`,
        );
        const gh = run(
          "gh",
          [
            "secret",
            "set",
            SECRET,
            "--org",
            org,
            "--visibility",
            "selected",
            "--repos",
            repos.join(","),
          ],
          { input: canonicalText(raw), stdio: ["pipe", "inherit", "inherit"] },
        );
        if (gh.status !== 0)
          throw new Error(
            "gh secret set failed (above). Its token needs admin:org: gh auth refresh -s admin:org. Nothing was changed on the Studio",
          );
        say(
          `   set: ${describeCounts(f)}. Each repo's next CI run prints the fingerprint it got`,
        );
      } else
        say(
          `1. the org secret: skipped (--no-secret). It must show ${f.id} in each repo's next CI run`,
        );
      if (!studio) {
        say("2. the Studio: skipped (--no-studio)");
        return 0;
      }
      say(`2. the Studio's copies, as root, from root's kit (${ROOT_KIT})`);
      const fd = fs.openSync(file, "r");
      try {
        const sudo = run(
          "sudo",
          [`${ROOT_KIT}/circlechat/kit/names-list-install.sh`, ...envs],
          { stdio: [fd, "inherit", "inherit"] },
        );
        if (sudo.status !== 0)
          throw new Error(
            `the Studio's step failed (above).${secret ? " The org secret is already set:" : ""} run sync again once the cause is fixed`,
          );
      } finally {
        fs.closeSync(fd);
      }
      say(`every copy must show: ${f.id}`);
      return 0;
    }
    return usage();
  } catch (e) {
    console.error(`names-list: ${e.message}`);
    return 1;
  }
}

// Run as a script, compared by real path: root runs the kit through /opt/recursica-kit/current, a link
// to the commit's folder, and Node gives import.meta.url the real path. Compared as given, the two
// never matched there, and the script did nothing and exited 0.
const startedAsScript = (() => {
  try {
    return (
      fs.realpathSync(process.argv[1] ?? "") ===
      fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
})();
if (startedAsScript) process.exitCode = await main();
