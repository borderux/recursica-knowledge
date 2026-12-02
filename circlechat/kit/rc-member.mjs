#!/usr/bin/env node
// The role of one account on a RecursicaChat 2.0 server, read from the server's database, read-only.
// For a server named by recursicachat.instance, circlechat/rc-session.sh and circlechat/rc-check-agent.sh
// run it as root before they make a session: on a named server the kit signs in as a member account
// only, never as an owner, an admin, a builder or an account that sets up agents. Agents are added
// by an admin on the server's own form.
//
//   node rc-member.mjs <database> <email>    prints the account's role (owner, admin, builder or
//                                            member), or "none" for no such account
// Exit 1 when the database can't be read.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

/** The account's role, or "none". Throws when the database can't be read. */
export async function accountRole(dbFile, email) {
  if (!fs.existsSync(dbFile)) throw new Error(`no database at ${dbFile}`);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    return db.prepare("SELECT role FROM users WHERE lower(email) = lower(?)").get(String(email))?.role ?? "none";
  } finally { db.close(); }
}

export async function main(argv = process.argv.slice(2), { out = (t) => process.stdout.write(t), log = console.error } = {}) {
  const [dbFile, email] = argv;
  if (!dbFile || !email) {
    log("usage: rc-member.mjs <database> <email>");
    return 2;
  }
  try {
    out(`${await accountRole(dbFile, email)}\n`);
    return 0;
  } catch (e) {
    log(`The account's role could not be read: ${e.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main();
