// The posts and the morning line for operating system updates a person installs by hand
// (os-update-notices.mjs), from invented update lists. Nothing here runs softwareupdate or
// PowerShell, or reaches Slack: each test passes its own list and its own post.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PENDING_FILE, cleanName, listDue, macItems, mergePending, newUpdatesPost, notifyStep, readPending, reminderText, windowsItems, writePending,
} from "./os-update-notices.mjs";
import { parseSoftwareUpdate } from "./updates.mjs";

const TZ = "America/New_York";
const DAY = 24 * 3600_000;
// 10:00 in New York
const NOW = Date.parse("2026-12-04T15:00:00Z");

const MAC_LIST = `Software Update Tool

Finding available software
Software Update found the following new or updated software:
* Label: macOS Tahoe 26.2-25C56
\tTitle: macOS Tahoe 26.2, Version: 26.2, Size: 4000000KiB, Recommended: YES, Action: restart,
* Label: Safari26.2-26.2
\tTitle: Safari, Version: 26.2, Size: 200000KiB, Recommended: YES,
`;
const RSR_LIST = `Software Update found the following new or updated software:
* Label: macOS Tahoe 26.1 (a)-25B5078a
\tTitle: macOS Tahoe 26.1 (a), Version: 26.1 (a), Size: 90000KiB, Recommended: YES, Action: restart,
`;
const WIN_SEARCH = JSON.stringify({
  pending: [
    { title: "2026-12 Cumulative Update for Windows 11 Version 24H2 for x64-based Systems (KB5070001)", kb: ["5070001"], reboot: 2, security: true, released: "2026-12-02" },
    { title: "Security Intelligence Update for Microsoft Defender Antivirus - KB2267602 (Version 1.441.1.0)", kb: ["2267602"], reboot: 0, security: false, released: "2026-12-04" },
  ],
});
const mac = (list = MAC_LIST) => macItems(parseSoftwareUpdate(list, 26));
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), "os-updates-"));

test("macOS updates: name, version, label, restart and security response", () => {
  assert.deepEqual(mac(), [
    { key: "macos:macOS Tahoe 26.2-25C56@26.2", os: "macos", name: "macOS Tahoe 26.2", version: "26.2", label: "macOS Tahoe 26.2-25C56", restart: true, security: false },
    { key: "macos:Safari26.2-26.2@26.2", os: "macos", name: "Safari", version: "26.2", label: "Safari26.2-26.2", restart: false, security: false },
  ]);
  const [rsr] = mac(RSR_LIST);
  assert.equal(rsr.security, true, "a Rapid Security Response's version ends with a letter");
  const [bsi] = macItems([{ label: "BSI-26.2.1", name: "Background Security Improvement 26.2.1", version: "26.2.1", reboot: false, rapid: true }]);
  assert.equal(bsi.security, true);
  const [odd] = macItems([{ label: "Odd'; rm -rf /", name: "Odd", version: "1", reboot: true }]);
  assert.equal(odd.label, null, "a label outside the safe characters gets no command");
});

test("a name from the operating system posts with no mention, link, code span break or control character", () => {
  assert.equal(cleanName("<!channel> Safari `x` & <https://example.com|y>\n\u0007"), "‹!channel› Safari 'x' and ‹https://example.com|y›");
  assert.equal([...cleanName("x".repeat(300))].length, 120);
  assert.equal(cleanName("x".repeat(300)).at(-1), "…");
});

test("Windows: only the updates that restart the computer count, with the KB number, security flag and release day", () => {
  const items = windowsItems(WIN_SEARCH);
  assert.deepEqual(items, [{
    key: "windows:KB5070001", os: "windows", name: "2026-12 Cumulative Update for Windows 11 Version 24H2 for x64-based Systems (KB5070001)",
    version: "KB5070001", restart: true, security: true, released: Date.parse("2026-12-02T12:00:00Z"),
  }]);
  assert.deepEqual(windowsItems(JSON.stringify({ pending: { title: "One update", kb: "5070002", reboot: 1, security: false } })).map((u) => [u.key, u.version, u.security, "released" in u]),
    [["windows:KB5070002", "KB5070002", false, false]], "a single update and no release day");
  assert.deepEqual(windowsItems(JSON.stringify({ pending: [] })), []);
  assert.equal(windowsItems(""), null, "a failed search keeps the last list");
  assert.equal(windowsItems("Get-Item : access denied"), null);
  assert.equal(windowsItems("{}"), null);
});

test("the list is read once a day, from the first run of the day in the cluster's time zone", () => {
  assert.deepEqual(listDue({}, NOW, TZ), { due: true, day: "2026-12-04" });
  assert.equal(listDue({ checkedDay: "2026-12-04" }, NOW, TZ).due, false);
  assert.equal(listDue({ checkedDay: "2026-12-04" }, Date.parse("2026-12-05T04:59:00Z"), TZ).due, false, "23:59 the same day");
  assert.equal(listDue({ checkedDay: "2026-12-04" }, Date.parse("2026-12-05T05:01:00Z"), TZ).due, true, "00:01 the next day");
});

test("a new list keeps each update's first sight and post, adds the new ones, and drops the installed ones", () => {
  const before = [{ key: "a", firstSeen: 1, postedAt: 2 }, { key: "gone", firstSeen: 1, postedAt: 2 }];
  assert.deepEqual(mergePending(before, [{ key: "a" }, { key: "b" }], 50), [{ key: "a", firstSeen: 1, postedAt: 2 }, { key: "b", firstSeen: 50 }]);
});

test("the macOS post: each update's name, version, restart and security response, then the commands, ending with fdesetup authrestart", () => {
  const items = mergePending([], mac(), NOW);
  assert.equal(newUpdatesPost(items, { computer: "mac-a", now: NOW, tz: TZ }), [
    ":package: mac-a has 2 new macOS updates to install by hand:",
    "• macOS Tahoe 26.2: needs a restart, not a security response. Ready to install from Dec 11, 7 days after the update first showed.",
    "• Safari 26.2: no restart, not a security response. Ready to install from Dec 11, 7 days after the update first showed.",
    "At mac-a, in Terminal:",
    "`sudo softwareupdate --install 'macOS Tahoe 26.2-25C56'`",
    "`sudo softwareupdate --install 'Safari26.2-26.2'`",
    "`sudo fdesetup authrestart`",
  ].join("\n"));
});

test("a security response is ready at once; an update with no restart needs no fdesetup; an odd label goes to System Settings", () => {
  const rsr = mergePending([], mac(RSR_LIST), NOW);
  assert.equal(newUpdatesPost(rsr, { computer: "mac-a", now: NOW, tz: TZ }), [
    ":package: mac-a has a new macOS update to install by hand:",
    "• macOS Tahoe 26.1 (a): needs a restart, security response. Install at the next visit.",
    "At mac-a, in Terminal:",
    "`sudo softwareupdate --install 'macOS Tahoe 26.1 (a)-25B5078a'`",
    "`sudo fdesetup authrestart`",
  ].join("\n"));
  const safari = mergePending([], mac().filter((u) => !u.restart), NOW - 8 * DAY);
  const text = newUpdatesPost(safari, { computer: "mac-a", now: NOW, tz: TZ });
  assert.match(text, /Safari 26\.2: no restart, not a security response\. Ready to install\.\n/);
  assert.match(text, /\nNo restart needed\.$/);
  assert.doesNotMatch(text, /fdesetup/);
  const odd = mergePending([], macItems([{ label: "Odd'x", name: "Odd", version: "1", reboot: true }]), NOW);
  assert.match(newUpdatesPost(odd, { computer: "mac-a", now: NOW, tz: TZ }), /\nOdd 1: install from System Settings > General > Software Update, without restarting there\.\n`sudo fdesetup authrestart`$/);
});

test("the Windows post: the update, the day Windows installs it on its own, and what to do sooner", () => {
  const items = mergePending([], windowsItems(WIN_SEARCH), NOW);
  assert.equal(newUpdatesPost(items, { computer: "win-a", now: NOW, tz: TZ }), [
    ":package: win-a has a new Windows update that restarts the computer:",
    "• 2026-12 Cumulative Update for Windows 11 Version 24H2 for x64-based Systems (KB5070001): needs a restart, security update. Windows installs it on its own at 4 a.m. from Dec 9, then restarts.",
    "At win-a: Settings > Windows Update > Download & install all, then Restart now.",
  ].join("\n"));
  assert.match(newUpdatesPost(items, { computer: "win-a", now: NOW + 6 * DAY, tz: TZ }), /Windows may install it on its own at 4 a\.m\. tonight, then restart\./);
});

test("each update posts once; a failed post posts again the next run; a failed read keeps the last list", async () => {
  const posts = [];
  let answer = { ok: false };
  const post = async (text) => { posts.push(text); return answer; };
  let lists = 0;
  const list = async () => { lists++; return mac(); };
  const store = { items: [] };
  await notifyStep({ store, list, post, computer: "mac-a", now: NOW, tz: TZ });
  assert.equal(posts.length, 1);
  assert.equal(store.checkedDay, "2026-12-04");
  assert.ok(store.items.every((u) => !u.postedAt), "Slack refused the post");
  answer = { ok: true };
  await notifyStep({ store, list, post, computer: "mac-a", now: NOW + 3600_000, tz: TZ });
  assert.equal(lists, 1, "one read a day");
  assert.equal(posts.length, 2, "the next run posts again");
  assert.ok(store.items.every((u) => u.postedAt === NOW + 3600_000));
  await notifyStep({ store, list, post, computer: "mac-a", now: NOW + 7200_000, tz: TZ });
  assert.equal(posts.length, 2, "once per update");
  // The next day: Safari is installed, a new update shows, and only the new one posts.
  const next = async () => [mac()[0], ...macItems([{ label: "Command Line Tools for Xcode-26.2", name: "Command Line Tools for Xcode", version: "26.2", reboot: false }])];
  await notifyStep({ store, list: next, post, computer: "mac-a", now: NOW + DAY, tz: TZ });
  assert.deepEqual(store.items.map((u) => u.name), ["macOS Tahoe 26.2", "Command Line Tools for Xcode"]);
  assert.equal(posts.length, 3);
  assert.match(posts[2], /^:package: mac-a has a new macOS update to install by hand:\n• Command Line Tools for Xcode 26\.2: no restart/);
  assert.doesNotMatch(posts[2], /Tahoe/);
  // A read that fails keeps the list, and the next run reads again.
  const before = JSON.stringify(store.items);
  await notifyStep({ store, list: async () => null, post, computer: "mac-a", now: NOW + 2 * DAY, tz: TZ });
  assert.equal(JSON.stringify(store.items), before);
  assert.equal(store.checkedDay, "2026-12-05");
  assert.equal(posts.length, 3);
});

test("the morning line repeats each pending update, short, while one is pending", () => {
  const items = mergePending([], mac(), NOW);
  for (const u of items) u.postedAt = NOW;
  assert.equal(reminderText(items, { computer: "mac-a", now: NOW + DAY, tz: TZ }),
    ":package: *Updates to install by hand at mac-a:* macOS Tahoe 26.2 (restart, ready Dec 11); Safari 26.2 (no restart, ready Dec 11). The commands are in the post from Dec 4.");
  assert.match(reminderText(items, { computer: "mac-a", now: NOW + 8 * DAY, tz: TZ }), /macOS Tahoe 26\.2 \(restart, ready\); Safari 26\.2 \(no restart, ready\)/);
  const win = mergePending([], windowsItems(WIN_SEARCH), NOW);
  assert.equal(reminderText(win, { computer: "win-a", now: NOW, tz: TZ }),
    ":package: *Updates to install by hand at win-a:* 2026-12 Cumulative Update for Windows 11 Version 24H2 for x64-based Systems (KB5070001) (restart, security update, installs on its own Dec 9). The commands are in the post from Dec 4.");
  assert.equal(reminderText([], { computer: "mac-a", now: NOW, tz: TZ }), null);
  assert.equal(reminderText(undefined, { computer: "mac-a", now: NOW, tz: TZ }), null);
});

test("the pending list on disk: written for root alone, read back; a missing or broken file is an empty list", () => {
  const dir = folder();
  assert.deepEqual(readPending(dir), { items: [] });
  writePending(dir, { checkedDay: "2026-12-04", items: [{ key: "a" }] });
  assert.deepEqual(readPending(dir), { checkedDay: "2026-12-04", items: [{ key: "a" }] });
  assert.equal(fs.statSync(path.join(dir, PENDING_FILE)).mode & 0o777, 0o600);
  fs.writeFileSync(path.join(dir, PENDING_FILE), "{");
  assert.deepEqual(readPending(dir), { items: [] });
});

test("a post carries names, versions, dates and commands only", () => {
  const items = mergePending([], [...mac(), ...windowsItems(WIN_SEARCH)], NOW);
  const text = newUpdatesPost(items, { computer: "mac-a", now: NOW, tz: TZ });
  assert.doesNotMatch(text, /Size|KiB|Recommended|Label:|Title:/, "nothing from the list beyond names and versions");
  assert.doesNotMatch(text, /<|>(?! General| Software| Windows| Download)/, "no Slack mention or link");
});
