// The key that signs the RecursicaChat 2.0 server's tickets for internal apps
// (CIRCLECHAT_APP_TICKET_KEY, site.json recursicachat.app_tickets). install.sh runs it as root, with
// root's Node:
//
//   node app-ticket-key.mjs generate <path>   writes a new Ed25519 private key (PKCS#8 PEM, mode 600);
//                                             refuses a path that exists, and prints nothing of the key
//   node app-ticket-key.mjs public <path>     prints the public key (SPKI PEM), for the apps that
//                                             check the tickets
//   node app-ticket-key.mjs kid <path>        prints the key's id: the first 16 hex characters of the
//                                             SHA-256 of the public key's SPKI DER, as each ticket names it
//
// It reads only a plain file, never through a link, and never prints the private key or a parser's
// message, which could quote the file.
import { generateKeyPairSync, createPrivateKey, createPublicKey, createHash } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { isMain } from "../kit/main-module.mjs";

/** A new Ed25519 private key in PKCS#8 PEM, written to a new file of mode 600. */
export function generate(file) {
  const { privateKey } = generateKeyPairSync("ed25519");
  // wx: never over a file or a link already there
  writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
}

/** The Ed25519 private key in this plain file. Throws, without the file's contents, when it isn't one. */
export function readKey(file) {
  const st = lstatSync(file);
  if (!st.isFile()) throw new Error(`${file} isn't a plain file`);
  let key;
  try {
    key = createPrivateKey(readFileSync(file));
  } catch {
    throw new Error(`${file} isn't a private key in PEM`);
  }
  if (key.asymmetricKeyType !== "ed25519") throw new Error(`${file} isn't an Ed25519 key`);
  return key;
}

/** The public key, SPKI PEM. */
export const publicPem = (key) => createPublicKey(key).export({ type: "spki", format: "pem" }).toString();

/** The key's id, as the server's tickets name it. */
export const keyId = (key) => createHash("sha256").update(createPublicKey(key).export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);

if (isMain(import.meta.url)) {
  const [what, file] = process.argv.slice(2);
  try {
    if (!file) throw new Error("usage: app-ticket-key.mjs generate|public|kid <path>");
    if (what === "generate") generate(file);
    else if (what === "public") process.stdout.write(publicPem(readKey(file)));
    else if (what === "kid") console.log(keyId(readKey(file)));
    else throw new Error("usage: app-ticket-key.mjs generate|public|kid <path>");
  } catch (e) {
    console.error(`app-ticket-key.mjs: ${e.code === "EEXIST" ? `${file} already exists; nothing was written` : e.message}`);
    process.exit(1);
  }
}
