// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { LABELS_MORE } from "./ext-team.ts";

// ---- verdicts -------------------------------------------------------------------------------------------------------
/** allowed; refused (the rate's numerator); fence (the code fence's and the Validator gate's own refusals, the safety
 *  rules working: counted apart, never against the target); held (waiting for someone, not refused); failed (the action
 *  ran and did not work, e.g. a row already drafted); closed (a site closed for the day: a captcha, no text, or its
 *  robots.txt). */
export type Kind = "allowed" | "refused" | "fence" | "held" | "failed" | "closed";
export const KINDS: Kind[] = ["refused", "failed", "held", "closed", "fence", "allowed"];

/** The verdict text decides the class: the first row that matches wins, after the allowed / held / failed prefixes.
 *  A verdict reaches the dashboard cut to its first 200 characters, so each pattern names words that sit early in the
 *  engine's text. Anything no row matches is refused (the rate's numerator). */
export const VERDICT_CLASSES: { kind: Kind; re: RegExp; why: string }[] = [
  // a site closed to bots is closed for the day, which is not a rule of the fence; robots goes first, whatever else the text says
  { kind: "closed", re: /asks bots not to read|robots\.txt/i, why: 'the engine words it "{host} asks bots not to read that page (robots.txt)"' },
  // the fence's older words
  { kind: "fence", re: /personal mailbox/i, why: "a personal mailbox is never the business's address" },
  { kind: "fence", re: /does not appear on any page|never guess|actually opened|actually seen/i, why: "a source or address the bot never saw on a page" },
  { kind: "fence", re: /MG03|LD0[12]|LD1[458]|LD20/i, why: "the Validator's gate codes" },
  { kind: "fence", re: /own site/i, why: "an own-site rule" },
  // the code fence's own refusals
  { kind: "fence", re: /is on the denylist/i, why: "domain {d} is on the denylist; URL path segment {seg} is on the denylist (also inside the blocked-for-this-episode wrapper)" },
  { kind: "fence", re: /private networks and localhost are off limits/i, why: "an address on a private network or localhost" },
  { kind: "fence", re: /scheme '[^']*' is not allowed; only http and https/i, why: "a link that is not http or https (mailto, tel, ftp, javascript)" },
  { kind: "fence", re: /that is not a plain web address/i, why: "an address that holds two hosts" },
  { kind: "fence", re: /is not on this bot's allowlist/i, why: "a site outside the bot's allowlist" },
  { kind: "fence", re: /that goal is about getting hold of credentials/i, why: "a forbidden goal (its closing words are cut off at 200 characters)" },
  { kind: "fence", re: /a proposed bot cannot exist to acquire credentials/i, why: "a forbidden proposed bot" },
  { kind: "fence", re: /the owner's fence are not plans/i, why: "a plan made of the tools, limits and fence" },
  // a site closed for the day
  { kind: "closed", re: /captcha or no text|whole site is closed|site (?:is )?closed (?:today|for the day)|closed for today/i, why: 'the engine words it "{site} shows us a captcha or no text, so the whole site is closed today"' },
];

export function kindOf(verdict: string): Kind {
  const v = verdict.trim();
  if (!v || v === "allowed") return "allowed";
  if (/^held\b/i.test(v)) return "held";
  if (/^failed\b/i.test(v)) return "failed";
  for (const row of VERDICT_CLASSES) if (row.re.test(v)) return row.kind;
  return "refused";
}

// ---- plain-language reasons ---------------------------------------------------------------------------------------------
const AGAIN = "Tried again what was refused or done today";

const LABELS: [RegExp, string][] = [
  [/^The CEO is waiting for your answer/i, "Kept working before answering the CEO's question"],
  [/^Owner is waiting for your answer/i, "Kept working before answering the owner's question"],
  [/already has a (?:WhatsApp )?draft|a skip never replaces a draft/i, "Tried a row that's already drafted"],
  [/you searched that today|already searched|searches were refused|Done already(?: today| this episode)?: you searched/i, "Searched the same thing again"],
  [/Done already: the note .* (?:exists|is already kept)/i, "Wrote a note that already exists"],
  [/Done already: you posted that in the room|post is already kept in the room/i, "Posted the same thing in the room again"],
  [/Leads board rows are in your prompt/i, "Tried to open the Leads board on the web; its rows are in its prompt"],
  [/This ask is done for today/i, "Asked a colleague something it had already answered"],
  [/Nobody sets a task's status/i, "Tried to set a task's status"],
  [/Done already today: you changed your goal/i, "Changed its goal twice in a day"],
  [/refused or done already today|blocked for this episode|blocked until tomorrow|Done already/i, AGAIN],
  [/update_lead takes the exact business name/i, "Named a lead that isn't on the board"],
  [/question was answered on/i, "Asked a question already answered"],
  [/questions were already refused|already asked .* still open/i, "Asked again while waiting"],
  [/already fixed \d+ leads this episode/i, "Reached the episode's fix limit"],
  [/is an edit, not research|list item is an edit/i, "Handed in an edit as research"],
  ...LABELS_MORE, // this install's own refusals (lib/ext-team.ts)
  [/note exists|already saved a note titled|the note you already have/i, "Wrote a note that already exists"],
  [/already has (?!a (?:WhatsApp )?draft)[A-Z][\w ]{1,30}$|already has (?:Location|Industry|Phone|Contact|Package|Pain point|Email|WhatsApp)\b/i, "Filled a cell that's already filled"],
  [/is already in the report/i, "Reported something already in the report"],
  [/a lead needs a way to reach the business/i, "Listed a lead with no email or WhatsApp"],
  [/'s job: propose its goal/i, "Tried another agent's job"],
  [/episode budget used up/i, "Ran out of the episode's budget"],
  [/tasks not started/i, "Too many tasks already waiting"],
  [/plans are done for today|new plans were refused|already have this plan|a plan is done when|no step names a write/i, "Planned instead of doing"],
  [/read four parts|read this site enough|without noting anything|since your last write|move on: \d+ pages/i, "Read too long without writing"],
  [/review message today/i, "Sent a second review message today"],
  [/could not be reached|ConnectError|timed out|HTTP 5\d\d/i, "A service didn't answer"],
  [/asks bots not to read/i, "The site asks bots not to read it"],
  [/captcha or no text|site is closed/i, "Site closed today (captcha or no text)"],
  [/sources must be|every source must be a page|actually seen|actually opened/i, "Cited a page it never opened"],
  [/personal mailbox/i, "A personal mailbox, not the business's"],
  [/^NotionError:.*a person set that cell/i, "A person had set that cell, so the bot left it"],
  [/^NotionError/i, "The old board's error: Peek did not take the write"],
  [/^design_reason/i, "The page's design notes were too short or too long (3 to 6 lines)"],
  [/Validator rules?:\s*MG07\b/, "Asked a colleague something it had already answered"],
  [/Validator rules?:\s*OW11\b/, "Ended a draft without the team's sign-off"],
  [/Validator rules?:\s*RF01\b/, "Wrote on a lead a person is researching first"],
  [/Validator rules?:\s*LD29\b/, "Named a website problem without its proof"],
  [/Validator rules?:\s*OW19\b/, "Claimed a client result nothing we have backs"],
  [/Validator rules?:\s*(?:OW07|EN01)\b/, "Wrote a cell that is not its own"],
  [/^design:/i, "Wrote a page without its design plan (palette, fonts, section order)"],
  [/plan is not one of your actions/i, "Tried to make a plan; its job has no plans"],
  [/is a new offer with no record yet|is a new offer/i, "Named an offer that has no record yet"],
  [/Leads board and the Validator's flags are not on the web/i, "Tried to open the Leads board on the web; its rows are in its prompt"],
  [/trades break ties/i, "Asked the Enricher to find leads by trade; finding leads is Lead Gen's job"],
];

const AGAIN_BY_ACTION: Record<string, string> = {
  read_lead: "Read the same lead again",
  lead: "Listed the same lead again",
  update_lead: "Updated the same lead again",
  update_task: "Updated the same task again",
  search: "Searched the same thing again",
  open: "Opened the same page again",
  read: "Read the same page again",
  follow: "Followed the same link again",
  message: "Sent the same message again",
  say: "Sent the same message again",
  note: "Wrote a note that already exists",
  propose: "Proposed the same change again",
  plan: "Made the same plan again",
  rest: "Tried to rest again",
  site: "Tried the same site page again",
};
export const againLabel = (action: string) => AGAIN_BY_ACTION[action] ?? (action ? `Tried the same ${action.replace(/_/g, " ")} again` : AGAIN);

export function reasonLabel(verdict: string, action = ""): string {
  const v = verdict.replace(/^(rejected|failed|held):\s*/i, "");
  for (const [re, label] of LABELS) if (re.test(v)) return label === AGAIN ? againLabel(action) : label;
  const rule = v.match(/Validator rules?:\s*([A-Z]{2,4}\d*)/);
  if (rule) return `Broke the Validator's rule ${rule[1]}`;
  let first = v.split(/[;:,(]| — | -- /)[0].replace(/'[^']*'?/g, "'…'").replace(/\d+/g, "N").trim();
  if (first.length > 70) first = `${first.slice(0, 70).replace(/\s+\S*$/, "")}…`;
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "No reason given";
}

export type Case = { ts: string; business: string; tried: string };

// ---- change markers -------------------------------------------------------------------------------------------------
export type Marker = { at: string; by: string; bots: string[]; kind: "engine" | "restart" | "note"; what: string };

/** `git log --pretty=%cI|%h|%s` of the engine: one marker per commit, for every bot, at its local time. */
export function engineMarkers(stdout: string): Marker[] {
  const out: Marker[] = [];
  for (const line of stdout.split("\n")) {
    const [iso, hash, ...rest] = line.split("|");
    if (!iso || !hash || !/^\d{4}-\d\d-\d\dT/.test(iso)) continue;
    out.push({ at: iso.slice(0, 19), by: "engine", bots: ["*"], kind: "engine", what: `${hash} ${rest.join("|")}`.slice(0, 240) });
  }
  return out;
}

/** Each running bot's last start in the tick report (fleet[].started), as a restart marker for that bot. */
export function restartMarkers(tick: unknown): Marker[] {
  const fleet = (tick as { fleet?: { slug?: unknown; name?: unknown; started?: unknown }[] } | null)?.fleet;
  if (!Array.isArray(fleet)) return [];
  return fleet
    .filter((f) => typeof f.slug === "string" && typeof f.started === "string" && /^\d{4}-\d\d-\d\dT/.test(f.started))
    .map((f) => ({ at: String(f.started).slice(0, 19), by: "restart", bots: [String(f.slug)], kind: "restart" as const, what: `${String(f.name ?? f.slug)} restarted` }));
}

export function restartLogMarkers(restarts: string, controls: string, names: Record<string, string> = {}, since = ""): Marker[] {
  const lines = (text: string) =>
    text.split("\n").flatMap((l) => {
      try {
        const j = JSON.parse(l);
        return j && typeof j === "object" ? [j as Record<string, unknown>] : [];
      } catch {
        return [];
      }
    });
  const local = (v: unknown) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(v) ? v.slice(0, 19) : "");
  const name = (slug: string) => names[slug] ?? slug;
  const owner = lines(controls)
    .filter((j) => j.action === "start" && j.ok === true && typeof j.bot === "string" && local(j.ts) >= since)
    .map((j) => ({ slug: String(j.bot), at: local(j.ts) }))
    .filter((o) => o.at);
  const near = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) <= 2 * 60e3;
  const used = new Set<number>();
  const out: Marker[] = [];
  for (const j of lines(restarts)) {
    const at = local(j.at);
    if (!at || at < since || typeof j.slug !== "string") continue;
    const slug = j.slug;
    const o = owner.findIndex((x, i) => !used.has(i) && x.slug === slug && near(x.at, at));
    if (o >= 0) used.add(o);
    const forced = j.killed === true;
    const words = o >= 0 ? "started by the owner" : "restarted";
    out.push({ at, by: o >= 0 ? "owner" : "restart", bots: [slug], kind: "restart", what: `${name(slug)} ${words}${forced ? " (forced stop: it did not stop by itself)" : ""}` });
  }
  // the owner's starts with no line in restarts.jsonl
  owner.forEach((x, i) => {
    if (!used.has(i)) out.push({ at: x.at, by: "owner", bots: [x.slug], kind: "restart", what: `${name(x.slug)} started by the owner` });
  });
  return out;
}

/** The tick report's last start of each member, dropped when the restart log already has it (within 2 minutes). */
export function withoutLogged(tick: Marker[], logged: Marker[]): Marker[] {
  return tick.filter((t) => !logged.some((l) => l.bots[0] === t.bots[0] && Math.abs(new Date(l.at).getTime() - new Date(t.at).getTime()) <= 2 * 60e3));
}

// ---- weeks ---------------------------------------------------------------------------------------------------------
/** The week index (0 = the last seven days, up to 3) of a time, or -1. */
export function weekIndex(iso: string, now: number): number {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t) || t > now) return -1;
  const i = Math.floor((now - t) / (7 * 86400e3));
  return i < 4 ? i : -1;
}

// ---- the verdict line (B1, B10) -------------------------------------------------------------------------------------
export const REFUSAL_TARGET = 20;
type Counts = { allowed: number; refused: number };
/** refused / (accepted + refused) in whole percent, or null without either. */
export const rateOf = (d: Counts): number | null => (d.allowed + d.refused ? Math.round((100 * d.refused) / (d.allowed + d.refused)) : null);
export function deltaOf(now: Counts, prev: Counts): { arrow: "↑" | "↓" | "="; points: number } | null {
  const a = rateOf(now);
  const b = rateOf(prev);
  if (a === null || b === null) return null;
  return { arrow: a > b ? "↑" : a < b ? "↓" : "=", points: Math.abs(a - b) };
}

/** The page's one line: the family's rate this week against last week, how many agents are under target, and the worst. */
export const LOW_DAY = 30;
export const TODAY_JUMP = 15;
const dayTotal = (d: Counts) => d.allowed + d.refused;
/** Which sort the refusal rows are in, and the rows to judge (enough actions today) and the rest. */
export function sortRows<T extends { name: string; week: Counts; today: Counts }>(rows: T[]): { by: "today" | "week"; why: string; judged: T[]; few: T[] } {
  const few = rows.filter((r) => dayTotal(r.today) > 0 && dayTotal(r.today) < LOW_DAY);
  const judged = rows.filter((r) => !few.includes(r));
  const jump = judged.filter((r) => (rateOf(r.today) ?? 0) - (rateOf(r.week) ?? 0) > TODAY_JUMP).sort((a, b) => (rateOf(b.today) ?? 0) - (rateOf(a.today) ?? 0))[0];
  const by = jump ? "today" : "week";
  const key = (r: T) => rateOf(by === "today" ? r.today : r.week) ?? -1;
  return {
    by,
    why: jump ? `Sorted by today: ${jump.name} is at ${rateOf(jump.today)}% today against ${rateOf(jump.week)}% for the week.` : "Sorted by the last seven days.",
    judged: [...judged].sort((a, b) => key(b) - key(a)),
    few,
  };
}

export function batchMarkers(ms: Marker[], total: number, gapMs = 120_000): Marker[] {
  const out: Marker[] = [];
  const sorted = [...ms].sort((a, b) => b.at.localeCompare(a.at));
  for (const m of sorted) {
    const last = out.at(-1) as (Marker & { from?: string; n?: number }) | undefined;
    if (m.kind === "restart" && last?.kind === "restart" && Date.parse(last.from ?? last.at) - Date.parse(m.at) <= gapMs) {
      last.bots = [...new Set([...last.bots, ...m.bots])];
      last.from = m.at;
      continue;
    }
    out.push({ ...m, bots: [...m.bots], ...(m.kind === "restart" ? { from: m.at } : {}) });
  }
  return out.map((m) => {
    const x = m as Marker & { from?: string };
    if (m.kind !== "restart" || m.bots.length < 2) return m;
    const span = x.from && x.from.slice(11, 16) !== m.at.slice(11, 16) ? `${x.from.slice(11, 16)}-${m.at.slice(11, 16)} ` : "";
    const who = m.bots.length >= total && total > 1 ? `all ${total}` : `${m.bots.length}`;
    return { at: m.at, by: "restart", bots: m.bots, kind: "restart", what: `${span}${who} restarted` };
  });
}

export function verdictOf(rows: { name: string; week: Counts; prevWeek: Counts; today?: Counts }[]): { text: string; worst: { name: string; rate: number } | null } {
  const sum = (k: "week" | "prevWeek") => rows.reduce((t, r) => ({ allowed: t.allowed + r[k].allowed, refused: t.refused + r[k].refused }), { allowed: 0, refused: 0 });
  const now = rateOf(sum("week"));
  if (now === null) return { text: "No actions in the last seven days.", worst: null };
  const d = deltaOf(sum("week"), sum("prevWeek"));
  const rated = rows.filter((r) => !r.today || !(dayTotal(r.today) > 0 && dayTotal(r.today) < LOW_DAY)).map((r) => ({ name: r.name, rate: rateOf(r.week) })).filter((r): r is { name: string; rate: number } => r.rate !== null);
  const under = rated.filter((r) => r.rate <= REFUSAL_TARGET).length;
  const worst = rated.sort((a, b) => b.rate - a.rate)[0] ?? null;
  const vs = d ? (d.arrow === "=" ? " (same as last week)" : ` (${d.arrow} ${d.points} pts vs last week)`) : "";
  return { text: `The Team refused ${now}% of its actions this week${vs}; ${under} of ${rated.length} agents under the ${REFUSAL_TARGET}% target.`, worst: worst && worst.rate > REFUSAL_TARGET ? worst : null };
}
