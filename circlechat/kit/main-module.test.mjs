// A kit script run through a link still runs (kit/main-module.mjs). Root runs the kit through
// /opt/recursica-kit/current, a link to one commit's copy, and /tmp is a link on a Mac. A script
// whose run-as-a-program check compares process.argv[1] with import.meta.url as text exits 0 there
// having done nothing, as a sealed stack's gateway render did.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isMain } from "./main-module.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const kit = path.resolve(here, "..");

// A copy's folder <dir>/abc/, and <dir>/current, a link to it, as root's copies of the kit are.
function copyWithLink() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "main-module-"));
  const copy = path.join(dir, "abc");
  fs.mkdirSync(copy);
  fs.symlinkSync("abc", path.join(dir, "current"));
  const helper = pathToFileURL(path.join(here, "main-module.mjs")).href;
  fs.writeFileSync(path.join(copy, "entry.mjs"), `import { isMain } from ${JSON.stringify(helper)};\nimport "./lib.mjs";\nconsole.log(isMain(import.meta.url) ? "main" : "not main");\n`);
  fs.writeFileSync(path.join(copy, "lib.mjs"), `import { isMain } from ${JSON.stringify(helper)};\nif (isMain(import.meta.url)) console.log("lib ran as main");\n`);
  return { dir, copy };
}

test("a script run through a link, or through its own path, is the program; a module it imports is not", () => {
  const { dir, copy } = copyWithLink();
  for (const entry of [path.join(dir, "current", "entry.mjs"), path.join(copy, "entry.mjs")]) {
    const r = spawnSync(process.execPath, [entry], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "main", entry);
  }
});

test("isMain says no with no program, or a program that doesn't exist", () => {
  assert.equal(isMain(import.meta.url, ""), false);
  assert.equal(isMain(import.meta.url, "/no/such/file.mjs"), false);
  assert.equal(isMain(import.meta.url, path.join(here, "main-module.mjs")), false);
});

const sources = (dir) => fs.readdirSync(dir, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && !f.split(path.sep).includes("node_modules"))
  .map((f) => path.join(dir, f));

test("no kit script compares process.argv[1] with import.meta.url as text", () => {
  const bad = [];
  for (const f of sources(kit)) {
    fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (line.includes("process.argv[1]") && line.includes("import.meta.url") && !line.includes("realpathSync")) bad.push(`${path.relative(kit, f)}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], "use isMain from kit/main-module.mjs, or compare both paths after every link");
});

// Files the kit copies alone, out of the kit, import nothing from outside their own folder: the
// gateway's files go alone into its app folder (setup-host.sh, gateway/install-tenant.sh), and
// rc-clear.mjs alone into the server's bin folder (recursicachat/install.sh) and into a build (rc-deploy.sh).
test("the files the kit copies alone import nothing from outside their folder", () => {
  for (const f of ["gateway/router.mjs", "gateway/keys.mjs", "gateway/key-check.mjs", "gateway/reply-caps.mjs", "recursicachat/rc-clear.mjs"]) {
    const text = fs.readFileSync(path.join(kit, f), "utf8");
    assert.doesNotMatch(text, /from\s+["']\.\.\//, f);
  }
});
