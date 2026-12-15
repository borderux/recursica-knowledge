#!/usr/bin/env node
/**
 * Reads one switch from .github/WORKFLOW_CONFIG.json for a workflow, after checking the file against
 * .github/WORKFLOW_CONFIG.schema.json. The schema says what each switch runs.
 *
 *   node scripts/workflow-config.mjs <switch> [--base <sha>]
 *       Writes on=true or on=false to $GITHUB_OUTPUT, and prints the switch's value. A workflow step
 *       with an id reads the value as steps.<id>.outputs.on. With --base, the file and the schema
 *       come from that commit, so a pull request cannot turn off a check that judges the pull
 *       request. When that commit has no file, the checked-out copy decides.
 *   node scripts/workflow-config.mjs --check
 *       Checks the checked-out file against the schema.
 *
 * Exits 1 when the file does not fit the schema or the switch is not in the schema, so a typo fails
 * the run instead of leaving a workflow on or off by accident.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG = ".github/WORKFLOW_CONFIG.json";
export const SCHEMA = ".github/WORKFLOW_CONFIG.schema.json";

// The keywords the validator below knows. A schema that uses any other is refused, never half-checked.
const KNOWN = new Set([
  "$schema",
  "title",
  "description",
  "type",
  "required",
  "additionalProperties",
  "properties",
]);
const TYPES = {
  object: (v) => v !== null && typeof v === "object" && !Array.isArray(v),
  boolean: (v) => typeof v === "boolean",
  string: (v) => typeof v === "string",
};

/** Checks the config against the schema. Returns a list of problems, empty when the config fits. */
export function validate(config, schema) {
  const problems = [];
  const walk = (v, s, at) => {
    for (const k of Object.keys(s))
      if (!KNOWN.has(k))
        throw new Error(
          `${SCHEMA} uses ${k}, which scripts/workflow-config.mjs doesn't know: teach the validator first`,
        );
    if (!TYPES[s.type])
      throw new Error(
        `${SCHEMA} uses type ${s.type}, which the validator doesn't know`,
      );
    if (!TYPES[s.type](v)) return problems.push(`${at} must be a ${s.type}`);
    if (s.type !== "object") return;
    for (const r of s.required ?? [])
      if (!Object.hasOwn(v, r)) problems.push(`${at} needs "${r}"`);
    for (const key of Object.keys(v)) {
      if (s.properties && Object.hasOwn(s.properties, key))
        walk(v[key], s.properties[key], `"${key}"`);
      else if (s.additionalProperties === false)
        problems.push(`"${key}" is not a switch the schema knows`);
    }
  };
  walk(config, schema, CONFIG);
  return problems;
}

const git = (...args) =>
  spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });

/** Reads a file from a commit, or from the checkout when no commit is given or the commit has none. */
function read(file, base) {
  if (base && git("cat-file", "-e", `${base}:${file}`).status === 0)
    return git("show", `${base}:${file}`).stdout;
  return fs.readFileSync(path.join(ROOT, file), "utf8");
}

/** The config and its schema, from one place, checked. Throws with every problem when the file does not fit. */
export function loadConfig(base) {
  const config = JSON.parse(read(CONFIG, base));
  const schema = JSON.parse(read(SCHEMA, base));
  const problems = validate(config, schema);
  if (problems.length)
    throw new Error(
      `${CONFIG} doesn't fit ${SCHEMA}:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
  return { config, schema };
}

/** One switch's value. Throws when the schema has no such switch. */
export function readSwitch(name, base) {
  const { config, schema } = loadConfig(base);
  if (name === "$schema" || !Object.hasOwn(schema.properties, name))
    throw new Error(`${SCHEMA} has no switch named "${name}"`);
  return config[name];
}

function main(argv) {
  const baseAt = argv.indexOf("--base");
  const base = baseAt >= 0 ? argv[baseAt + 1] : undefined;
  const rest =
    baseAt >= 0
      ? argv.filter((_, i) => i !== baseAt && i !== baseAt + 1)
      : argv;
  if (rest[0] === "--check") {
    loadConfig(base);
    console.log(`✓ ${CONFIG} fits ${SCHEMA}.`);
    return;
  }
  if (rest.length !== 1)
    throw new Error(
      "usage: node scripts/workflow-config.mjs <switch> [--base <sha>] | --check",
    );
  const on = readSwitch(rest[0], base);
  console.log(`${rest[0]}: ${on ? "on" : "off"} (${CONFIG})`);
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `on=${on}\n`);
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) ===
    fs.realpathSync(fileURLToPath(import.meta.url))
) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`workflow-config: ${e.message}`);
    process.exit(1);
  }
}
