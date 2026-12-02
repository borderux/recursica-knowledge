// The morning summary's lines on reply caps (gateway/reply-caps.mjs): yesterday's replies that
// stopped at their route's cap, and the callers that hung up while a cluster model answered. A reply
// at its cap was cut short. A hang-up leaves the model generating, up to the cap, with nothing to show
// for it. Read from the gateway's spend log on the control computer; a quiet day adds nothing.
import { spendByDay } from "./usage-export.mjs";

const count = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join(", ");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The section for one day's spend log lines (strings or objects), or null when there is nothing to say. */
export function replyCapText(lines, day) {
  const atCap = new Map(), atCapBy = new Map(), hungUp = new Map();
  for (const l of lines) {
    let e; try { e = typeof l === "string" ? JSON.parse(l) : l; } catch { continue; }
    if (!e || e.route === "kev") continue;
    const route = String(e.route ?? "(no route)");
    if (e.at_reply_cap === true) {
      atCap.set(route, (atCap.get(route) ?? 0) + 1);
      const who = `${route} by ${e.agent ?? "(no agent)"}`;
      atCapBy.set(who, (atCapBy.get(who) ?? 0) + 1);
    }
    // a cluster request the caller left while the model answered
    if (e.status === 499 && e.key === "cluster") hungUp.set(route, (hungUp.get(route) ?? 0) + 1);
  }
  const capped = [...atCap.values()].reduce((a, b) => a + b, 0);
  const gone = [...hungUp.values()].reduce((a, b) => a + b, 0);
  if (!capped && !gone) return null;
  const out = [`:warning: *Reply caps on ${day}:*`];
  if (capped) out.push(`${plural(capped, "reply", "replies")} stopped at the route's reply cap, so ${capped === 1 ? "it was" : "they were"} cut short: ${count(atCapBy)}. A loop that ran on, or a cap too low for the work: check the cap against the route's real replies with \`node circlechat/gateway/reply-caps.mjs\`.`);
  if (gone) out.push(`${plural(gone, "caller", "callers")} hung up while a cluster model answered (${count(hungUp)}). The model may have gone on to the cap.`);
  return out.join("\n");
}

/** The section for `day` from the spend log, or null. Never throws: a log that can't be read says so. */
export async function replyCapSection({ spendLog, day, tz, read = spendByDay }) {
  try {
    const byDay = await read(spendLog, [day], tz);
    return replyCapText(byDay[day] ?? [], day);
  } catch (e) {
    return `:warning: *Reply caps:* the spend log couldn't be read (${String(e?.message ?? "no detail").slice(0, 200)}), so replies cut at a cap aren't listed.`;
  }
}
