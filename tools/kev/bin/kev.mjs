#!/usr/bin/env node
// Usage: kev [--json] [--root <dir>] <screen file> [...]
//        kev [--json] [--root <dir>] --component <name> --items <file> <component file> [...]
import { triage } from "../src/triage.mjs";
import { readItems, triageComponent } from "../src/component.mjs";
import { toMarkdown } from "../src/report.mjs";

const USAGE = "usage: kev [--json] [--root <dir>] <screen file> [...]\n       kev [--json] [--root <dir>] --component <name> --items <file> <component file> [...]";
const args = process.argv.slice(2);
const json = args.includes("--json");
const valued = ["--root", "--component", "--items"];
const value = (flag) => {
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
};
const taken = new Set(valued.flatMap((f) => (args.indexOf(f) >= 0 ? [args.indexOf(f) + 1] : [])));
const unknown = args.filter((a, i) => a.startsWith("--") && !taken.has(i) && a !== "--json" && !valued.includes(a));
const files = args.filter((a, i) => !a.startsWith("--") && !taken.has(i));
const root = value("--root");
const component = value("--component");
const itemsFile = value("--items");
if (!files.length || unknown.length || valued.some((f) => args.includes(f) && !value(f)) || !component !== !itemsFile) {
  console.error(USAGE);
  process.exit(2);
}
try {
  const r = component ? await triageComponent(files, { root, name: component, items: readItems(itemsFile) }) : await triage(files, { root });
  console.log(json ? JSON.stringify(r, null, 2) : toMarkdown(r));
} catch (err) {
  console.error(`kev failed: ${err.message}`);
  process.exit(1);
}
