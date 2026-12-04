// Operating system updates that a person installs by hand: the list, the posts and the morning
// reminder. updates.mjs reads the updates and calls these functions. Nothing here runs a command.
//
// A Mac with FileVault on keeps macOS's automatic installs off: an unattended restart stops at the
// FileVault password screen, and the computer stays down until a person types the password. So a
// person installs each macOS update at the computer, then restarts with `sudo fdesetup authrestart`,
// which restarts once without the password screen. Windows installs its quality updates on its own
// 7 days after the release, at 4 a.m., and restarts (windows/install-windows-guard.ps1). So the
// cluster's channel hears of each update that restarts Windows before that day.
//
// Rules:
//   - The update job reads the pending updates once a day, at its first run of each day in the
//     cluster's time zone. A read that fails keeps the last list, and the next hourly run reads again.
//   - Each new update posts once, with its name, its version, whether it needs a restart and whether
//     it is a security response, then the commands to run at the computer. A failed post posts again
//     the next hour.
//   - The morning summary repeats one short line for each update while the update is pending.
//   - A post carries names, versions, dates and the commands, and nothing else. Each name comes from
//     the operating system's own list, so each name is cleaned before posting: no mention, link or
//     control character, and at most 120 characters.
//   - On Windows, only an update that restarts the computer counts. Windows installs the rest, such
//     as virus definitions, without a restart.
import fs from "node:fs";
import path from "node:path";
import { localParts } from "./daily-summary.mjs";

const DAY = 24 * 3600_000;
export const SOAK_DAYS = 7;
export const PENDING_FILE = "os-updates-pending.json";
const NAME_MAX = 120;
// The characters an Apple update label holds, such as "macOS Tahoe 26.2-25C56". A label with any
// other character gets no command: the post sends the person to System Settings instead.
const SAFE_LABEL = /^[A-Za-z0-9 ._()+,-]+$/;

/** A name or a version, safe to post: no mention, link, code span break or control character. */
export function cleanName(text) {
  const t = String(text ?? "").replace(/</g, "‹").replace(/>/g, "›").replace(/&/g, "and").replace(/`/g, "'")
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const chars = [...t];
  return chars.length > NAME_MAX ? chars.slice(0, NAME_MAX - 1).join("") + "…" : t;
}

/** Whether the update job reads the list this run: once a day, from the first run of the day. */
export function listDue(store, now, tz) {
  const { day } = localParts(now, tz);
  return { due: store.checkedDay !== day, day };
}

/** A date in the cluster's time zone, such as "Dec 11". */
export const shortDate = (at, tz) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(at));

/**
 * The macOS updates in softwareupdate's list, as pending items. A security response is a Rapid
 * Security Response or a Background Security Improvement: Apple names both in the title, and a
 * Rapid Security Response's version ends with a letter, such as "13.4.1 (a)".
 *   ups: updates.mjs parseSoftwareUpdate's items
 */
export function macItems(ups) {
  return ups.map((u) => ({
    key: `macos:${u.label}@${u.version}`, os: "macos", name: cleanName(u.name), version: cleanName(u.version),
    label: SAFE_LABEL.test(u.label) ? u.label : null, restart: !!u.reboot,
    security: !!u.rapid || /\([a-z]\)\s*$/.test(String(u.version)),
  }));
}

/**
 * The Windows updates that restart the computer, as pending items, from the update search's JSON:
 *   { pending: [{ title, kb: ["5070000"], reboot: 0|1|2, security: true, released: "2026-12-09" }], reboot }
 * reboot is the update's RebootBehavior: 0 never restarts, 1 always restarts, 2 can ask for a restart.
 * Returns null when the text is not the search's JSON, so a failed search keeps the last list.
 */
export function windowsItems(text) {
  let w;
  try { w = JSON.parse(text); } catch { return null; }
  if (!w || typeof w !== "object" || !("pending" in w)) return null;
  return [].concat(w.pending ?? []).filter((u) => u && typeof u === "object" && Number(u.reboot) > 0).map((u) => {
    const kbs = [].concat(u.kb ?? []).map(String).filter((k) => /^\d+$/.test(k));
    // The release day, at noon UTC, so the day stays the same day in the cluster's time zone.
    const released = /^\d{4}-\d{2}-\d{2}$/.test(String(u.released)) ? Date.parse(`${u.released}T12:00:00Z`) : NaN;
    return {
      key: `windows:${kbs.length ? kbs.map((k) => `KB${k}`).join(",") : cleanName(u.title)}`, os: "windows", name: cleanName(u.title),
      version: kbs.map((k) => `KB${k}`).join(", "), restart: true, security: u.security === true,
      ...(Number.isFinite(released) ? { released } : {}),
    };
  });
}

/**
 * The new list, merged with the last one: an update still listed keeps its first sight and its post,
 * a new one gets now, and an update no longer listed is gone (installed, or withdrawn).
 */
export function mergePending(before, found, now) {
  const old = new Map((before ?? []).map((u) => [u.key, u]));
  return found.map((u) => {
    const o = old.get(u.key);
    return { ...u, firstSeen: o?.firstSeen ?? now, ...(o?.postedAt ? { postedAt: o.postedAt } : {}) };
  });
}

/** When a person may install a macOS update: at once for a security response, else 7 days after first sight. */
export const readyAt = (u) => (u.security ? u.firstSeen : u.firstSeen + SOAK_DAYS * DAY);
/** The day Windows installs an update on its own, 7 days after the release, at 4 a.m. */
export const windowsInstallsAt = (u) => (u.released ? u.released + SOAK_DAYS * DAY : null);

/** "macOS Tahoe 26.2", or "Safari 26.2": the version only when the name doesn't hold the version. */
export const nameVersion = (u) => (!u.version || u.name.includes(u.version) ? u.name : `${u.name} ${u.version}`);

// A single-quoted shell word. The label is SAFE_LABEL, so the label holds no quote.
const quoted = (label) => `'${label}'`;

/** One update's line in a post. */
export function updateLine(u, now, tz) {
  const restart = u.restart ? "needs a restart" : "no restart";
  const security = u.security ? "security response" : "not a security response";
  if (u.os === "windows") {
    const own = windowsInstallsAt(u);
    const when = own ? (own > now ? ` Windows installs it on its own at 4 a.m. from ${shortDate(own, tz)}, then restarts.` : " Windows may install it on its own at 4 a.m. tonight, then restart.") : "";
    return `• ${nameVersion(u)}: ${restart}, ${u.security ? "security update" : "not a security update"}.${when}`;
  }
  const ready = readyAt(u);
  const whenOk = u.security ? "Install at the next visit." : ready > now ? `Ready to install from ${shortDate(ready, tz)}, ${SOAK_DAYS} days after the update first showed.` : "Ready to install.";
  return `• ${nameVersion(u)}: ${restart}, ${security}. ${whenOk}`;
}

/** The commands for a person at the computer, as lines. */
export function commandLines(items, computer) {
  const mac = items.filter((u) => u.os === "macos"), win = items.filter((u) => u.os === "windows");
  const lines = [];
  if (mac.length) {
    lines.push(`At ${computer}, in Terminal:`);
    for (const u of mac) {
      lines.push(u.label ? `\`sudo softwareupdate --install ${quoted(u.label)}\`` : `${nameVersion(u)}: install from System Settings > General > Software Update, without restarting there.`);
    }
    lines.push(mac.some((u) => u.restart) ? "`sudo fdesetup authrestart`" : "No restart needed.");
  }
  if (win.length) lines.push(`At ${computer}: Settings > Windows Update > Download & install all, then Restart now.`);
  return lines;
}

/** The post for the updates not posted yet, or "" when every update has its post. */
export function newUpdatesPost(items, { computer, now, tz }) {
  const fresh = items.filter((u) => !u.postedAt);
  if (!fresh.length) return "";
  const win = fresh.every((u) => u.os === "windows");
  const head = win
    ? `:package: ${computer} has ${fresh.length === 1 ? "a new Windows update that restarts" : `${fresh.length} new Windows updates that restart`} the computer:`
    : `:package: ${computer} has ${fresh.length === 1 ? "a new macOS update" : `${fresh.length} new macOS updates`} to install by hand:`;
  return [head, ...fresh.map((u) => updateLine(u, now, tz)), ...commandLines(fresh, computer)].join("\n");
}

/** Marks the updates the post covered. */
export function markPosted(items, now) {
  for (const u of items) if (!u.postedAt) u.postedAt = now;
}

/** The morning summary's line, or null when nothing is pending. */
export function reminderText(items, { computer, now, tz }) {
  if (!items?.length) return null;
  const parts = items.map((u) => {
    const tags = [u.restart ? "restart" : "no restart", ...(u.security ? [u.os === "windows" ? "security update" : "security response"] : [])];
    if (u.os === "windows") { const own = windowsInstallsAt(u); if (own) tags.push(`installs on its own ${shortDate(own, tz)}`); }
    else tags.push(readyAt(u) > now ? `ready ${shortDate(readyAt(u), tz)}` : "ready");
    return `${nameVersion(u)} (${tags.join(", ")})`;
  });
  const first = Math.min(...items.map((u) => u.postedAt ?? u.firstSeen));
  return `:package: *Updates to install by hand at ${computer}:* ${parts.join("; ")}. The commands are in the post from ${shortDate(first, tz)}.`;
}

/** The pending list on disk: { checkedDay, items }. A missing or broken file is an empty list. */
export function readPending(stateDir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(stateDir, PENDING_FILE), "utf8"));
    return { checkedDay: typeof j.checkedDay === "string" ? j.checkedDay : undefined, items: Array.isArray(j.items) ? j.items : [] };
  } catch { return { items: [] }; }
}

export function writePending(stateDir, store) {
  fs.writeFileSync(path.join(stateDir, PENDING_FILE), JSON.stringify({ checkedDay: store.checkedDay, items: store.items }), { mode: 0o600 });
}

/**
 * One run's step: read the list when due, then post the updates not posted yet. Returns the store.
 *   list(): the pending items found now, or null when the read failed
 *   post(text): { ok } of one post in the cluster's channel
 */
export async function notifyStep({ store, list, post, computer, now, tz }) {
  const { due, day } = listDue(store, now, tz);
  if (due) {
    const found = await list();
    if (found) { store.items = mergePending(store.items, found, now); store.checkedDay = day; }
  }
  const text = newUpdatesPost(store.items, { computer, now, tz });
  if (text) {
    const r = await Promise.resolve().then(() => post(text)).catch(() => ({ ok: false }));
    if (r?.ok) markPosted(store.items, now);
  }
  return store;
}
