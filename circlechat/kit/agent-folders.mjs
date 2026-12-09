// An agent's folder in the kit's agents/. The folder carries the agent's role, such as
// agents/research-analyst-claire/ (agents/NAMES.md), and the handle stays claire: the `name` in the
// front matter of the folder's SKILL.md. Everything that has a handle and needs the agent's files
// (its runtime/recursicachat.json, its platform/) finds the folder here.
import fs from "node:fs";
import path from "node:path";

const nameIn = (file) => {
  if (!fs.existsSync(file)) return null;
  const front = /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(file, "utf8"))?.[1];
  return front ? (/^name:\s*["']?([a-z][a-z0-9-]*)["']?\s*$/m.exec(front)?.[1] ?? null) : null;
};

/**
 * The agent's folder under <root>/agents, relative to <root>, such as "agents/research-analyst-claire":
 * the folder whose SKILL.md names the handle; or, with none, the folder named the handle, or the one
 * folder ending in -<handle>. Null when there is none.
 */
export function agentFolder(root, handle) {
  const dir = path.join(root, "agents");
  if (!fs.existsSync(dir)) return null;
  const folders = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const named = folders.filter((f) => nameIn(path.join(dir, f, "SKILL.md")) === handle);
  if (named.length === 1) return `agents/${named[0]}`;
  if (folders.includes(handle)) return `agents/${handle}`;
  const ending = folders.filter((f) => f.endsWith(`-${handle}`));
  return ending.length === 1 ? `agents/${ending[0]}` : null;
}
