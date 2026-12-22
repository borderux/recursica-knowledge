// Every knob in one place. All are env vars so the CircleChat agent and the CLI share them.
import { INVENTORY } from "./skill.mjs";
const num = (name, fallback) => {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : Number(v);
};

export const config = {
  // The knowledge MCP server, the one way the QA decision model reads the skills (src/knowledge.mjs), and the file
  // that holds the QA decision model's key for it.
  knowledgeUrl: process.env.KNOWLEDGE_MCP_URL ?? "",
  knowledgeKeyFile: process.env.KNOWLEDGE_MCP_KEY_FILE ?? "",
  // Where relative screen paths in a chat message resolve from.
  appRoot: process.env.APP_ROOT ?? process.cwd(),
  // Kev-engine: the local model server. Any System One-compatible server works here.
  // One engine, or several, best first: KEV_ENGINE_URLS="http://a:8009,http://b:8009". A request
  // that cannot reach an engine (refused, timed out, 5xx), or whose key an engine refuses (401), is
  // retried on the next one.
  engineUrls: (process.env.KEV_ENGINE_URLS ?? process.env.KEV_ENGINE_URL ?? "http://localhost:8009")
    .split(",").map((u) => u.trim()).filter(Boolean),
  engineKey: process.env.KEV_ENGINE_KEY ?? "local",
  model: process.env.KEV_ENGINE_MODEL ?? "kev-latest",
  mock: process.env.KEV_MOCK === "1",

  // Thresholds on a Noul (probability of "yes, this is broken").
  // At or above FLAG: a lead. Between PASS and FLAG: unsure. Below PASS: clear.
  // Deliberately low PASS: a false "clear" is the expensive mistake here.
  flag: num("KEV_FLAG", 0.5),
  pass: num("KEV_PASS", 0.15),

  // Kev-engine's row: a request's state plus its longest question, in the engine's tokens
  // (SERVE_MAX_BRANCH in kev/model.py). The engine cuts a longer state without a word, and refuses
  // a question that no longer fits beside it (422). Every request is sized to it (src/fit.mjs).
  engineMaxTokens: num("KEV_ENGINE_MAX_TOKENS", 8192),
  // Characters per engine token for every character but a digit, which counts as one token
  // (src/fit.mjs tokensOf). A request the engine still refuses as too long is cut and asked again.
  charsPerToken: num("KEV_CHARS_PER_TOKEN", 2.4),
  // A file up to this many lines is judged whole; longer files are chunked. A unit whose request
  // is still over engineMaxTokens is cut further (src/fit.mjs).
  fileMaxLines: num("KEV_FILE_MAX_LINES", 250),
  // A design-rules skill is dropped when no unit scores at least this on "does this screen do
  // what the skill covers". Lenient on purpose: dropping a skill that applied is a miss.
  applies: num("KEV_APPLIES", 0.3),
  // An item is set aside as not checkable from source (needs a browser, or is about the
  // designer's process) below this probability of being checkable. Low on purpose.
  checkable: num("KEV_CHECKABLE", 0.2),

  chunkLines: num("KEV_CHUNK_LINES", 60),
  chunkOverlap: num("KEV_CHUNK_OVERLAP", 10),
  // Largest screen (all files, in lines) sent whole for the "is something missing" pass. The pass
  // also runs only when its request fits engineMaxTokens; a larger screen skips it, and says so.
  screenMaxLines: num("KEV_SCREEN_MAX_LINES", 1500),
  // Questions per engine request. Unknown server limit, so keep it modest and adjustable.
  batch: num("KEV_BATCH", 25),
  // Engine requests at once. KEV_MAX_IN_FLIGHT, when set, is the QA decision model's one limit: both of the QA decision model's pools
  // (skills, and units in each skill) run that wide, and one gate holds every engine request under
  // it. Without it, KEV_CONCURRENCY is the pools' width and the gate's limit. A gateway key's
  // max_parallel is the number to set: a request past it gets a 429.
  concurrency: num("KEV_CONCURRENCY", 8),
  maxInFlight: num("KEV_MAX_IN_FLIGHT", 0),
  timeoutMs: num("KEV_TIMEOUT_MS", 30000),

  // Skill text sent with each chunk: these sections only, capped. The checklist item itself
  // always goes in full. Lower = cheaper; too low and items like "outside the inventory above"
  // lose their referent.
  // "Accessibility baseline for every component" is in recursica-skill-design-system-conventions: the
  // rules each component's own Accessibility section used to repeat, now stated once. Without
  // it here, that skill's brief falls back to its first skillChars characters and the baseline,
  // near its end, is cut off.
  // A component skill's inventory and rules headings name the component, so they are found by
  // INVENTORY is the section headed "Variants" (see skill.mjs).
  skillSections: [INVENTORY, /^Rules for .+/, "Rules", "Accessibility", "Accessibility baseline for every component"],
  skillChars: num("KEV_SKILL_CHARS", 6000),
  // Skip chunks with no markup in the per-chunk pass. The whole-screen pass still sees them.
  jsxOnly: process.env.KEV_JSX_ONLY !== "0",

  cachePath: process.env.KEV_CACHE ?? ".kev-cache.json",
};

/** The QA decision model's one limit on engine requests in flight: KEV_MAX_IN_FLIGHT when set, else KEV_CONCURRENCY. */
export const inFlight = () => Math.max(1, Math.floor(config.maxInFlight > 0 ? config.maxInFlight : config.concurrency));
