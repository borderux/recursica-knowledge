// Whether a module is the program node was started with, for the kit's scripts that are both run and
// imported. Root runs the kit through links: /opt/recursica-kit/current is a link to one commit's
// copy, and /tmp is a link on a Mac. node gives process.argv[1] as the path was typed, through the
// link, but import.meta.url after every link, so comparing the two as text says no, and a script run
// through a link exits 0 having done nothing. Both paths are compared after every link here.
//
//   import { isMain } from "<relative path>/kit/main-module.mjs";
//   if (isMain(import.meta.url)) { ... }
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return fs.realpathSync(argv1) === fs.realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}
