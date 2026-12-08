// pf's rules read as plain lines, so the agentguard anchor's loaded rules can be compared with a rule
// file: the nightly security check (security-check.mjs) and the firewall step's anchor load
// (anchor-load.mjs) compare the same way. No pfctl call here: the callers run pfctl.

/**
 * pf's rules as plain lines, so the anchor's loaded rules (pfctl -a agentguard -sr) compare with
 * the rules pfctl reads from a file (pfctl -a agentguard -nvf <file>). The function:
 *   - trims each line and turns each run of spaces or tabs into one space;
 *   - drops blank lines;
 *   - drops pfctl's notes: lines that start "pfctl:", "No ALTQ", "ALTQ related", "See /etc/pf.conf"
 *     or "present in the main ruleset";
 *   - drops counter lines, which start with "[", such as "[ Evaluations: 10 Packets: 0 ... ]";
 *   - drops macro lines (name = value) and table lines (table <name> ...), which -nvf prints and
 *     -sr doesn't;
 *   - drops a rule number at the start of a line, such as "@3 ";
 *   - drops each label "..." from a rule.
 * Every other line stays, in order.
 */
export function normalizePfRules(text) {
  return String(text).split("\n")
    .map((l) => l.trim().replace(/\s+/g, " "))
    .filter((l) => l && !/^(pfctl:|No ALTQ|ALTQ related|See \/etc\/pf\.conf|present in the main ruleset|\[)/.test(l))
    .filter((l) => !/^[A-Za-z_][A-Za-z0-9_]* = /.test(l) && !/^table </.test(l))
    .map((l) => l.replace(/^@\d+ /, "").replace(/ label "[^"]*"/g, "").trim())
    .filter(Boolean);
}

/** The rules one list has that the other lacks, counted as many times as each appears. */
export function ruleDiff(want, got) {
  const left = [...got], missing = [];
  for (const w of want) {
    const i = left.indexOf(w);
    if (i < 0) missing.push(w); else left.splice(i, 1);
  }
  return { missing, extra: left, sameOrder: missing.length === 0 && left.length === 0 && want.every((w, i) => w === got[i]) };
}

// The lockdown rules in pfctl -a agentguard -sr: only they refuse outgoing traffic, with
// "block drop out log all". The base rules have no outgoing block.
export const pfLockdownLoaded = (rules) => /^block (drop|return) out\b.*\ball$/m.test(rules);
