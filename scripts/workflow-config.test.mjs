import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  CONFIG,
  SCHEMA,
  loadConfig,
  readSwitch,
  validate,
} from "./workflow-config.mjs";

const schema = JSON.parse(fs.readFileSync(SCHEMA, "utf8"));
const good = {
  release: false,
  releaseReminder: false,
  releaseChecks: false,
  commitEmails: true,
};

test("the committed config fits the schema, with every switch on", () => {
  const { config } = loadConfig();
  for (const name of Object.keys(schema.properties).filter(
    (k) => k !== "$schema",
  ))
    assert.equal(
      config[name],
      true,
      `${CONFIG} turns ${name} off in this repository`,
    );
});

test("a copy's config with switches off fits the schema", () => {
  assert.deepEqual(validate(good, schema), []);
});

test("a misspelled switch fails rather than leaving the real switch unset", () => {
  const { releaseReminder, ...rest } = good;
  const problems = validate({ ...rest, relaseReminder: false }, schema);
  assert.equal(problems.length, 2);
  assert.match(problems.join("\n"), /needs "releaseReminder"/);
  assert.match(problems.join("\n"), /"relaseReminder" is not a switch/);
});

test("a switch written as text fails", () => {
  assert.deepEqual(validate({ ...good, release: "false" }, schema), [
    '"release" must be a boolean',
  ]);
});

test("a workflow that names an unknown switch fails", () => {
  assert.throws(() => readSwitch("releases"), /no switch named "releases"/);
  assert.throws(() => readSwitch("$schema"), /no switch named/);
});

test("a schema keyword the validator does not know is refused", () => {
  assert.throws(
    () => validate(good, { ...schema, minProperties: 1 }),
    /doesn't know/,
  );
});
