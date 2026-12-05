// The Leaderboard: who is ahead. Results that reached a customer (replies, meetings, clients) weigh most; sends, follow-ups,
// a person's fix of an agent's draft and a day that meets the send goal add a little; a bounced email takes one off;
// and the work done on Peek (This week's Did count) adds a point for every few actions. Hours never earn points, so
// nobody wins by keeping a clock running. The owner sets the weights in Settings and is left off the board (the owner
// gives the rewards). Pure functions, tested.
import { dayStartOf } from "./periods";
import type { PersonWeek } from "./scoreboard";
import { dayIn } from "./send-goals";

export type Weights = {
  sent: number;
  replies: number;
  meetings: number;
  clients: number;
  /** a follow-up marked sent */
  followUps: number;
  /** an agent's email or WhatsApp draft a person rewrote, once per lead */
  fixed: number;
  /** each day a person met the daily goal, per channel (emails, WhatsApp) */
  goalDays: number;
  /** taken off for each email of theirs that bounced */
  bounced: number;
  /** one point for every this many things done on Peek (This week's Did); 0 is none */
  didPer: number;
};
// results weigh most (a reached customer matters most); one point for every 2 things done on Peek
export const DEFAULT_WEIGHTS: Weights = { sent: 1, replies: 18, meetings: 30, clients: 60, followUps: 1, fixed: 1, goalDays: 2, bounced: 1, didPer: 2 };
/** The outcomes a lead reaches (the first four columns); the rest are in EXTRAS. */
export const OUTCOMES = ["sent", "replies", "meetings", "clients"] as const;
export const EXTRAS = ["followUps", "fixed", "goalDays", "bounced", "didPer"] as const;

/** What a person did besides the outcomes, in the period. */
export type Extra = { followUps: number; fixed: number; goalDays: { email: number; whatsapp: number }; did: number };
export const NO_EXTRA: Extra = { followUps: 0, fixed: 0, goalDays: { email: 0, whatsapp: 0 }, did: 0 };

export type Standing = PersonWeek & { points: number; rank: number; extra: Extra };

export const weightsOf = (set?: Partial<Record<keyof Weights, unknown>>): Weights => ({
  ...DEFAULT_WEIGHTS,
  ...Object.fromEntries(Object.entries(set ?? {}).filter(([k, v]) => k in DEFAULT_WEIGHTS && typeof v === "number" && Number.isFinite(v) && v >= 0)),
});

/** Each part of a person's points: what, how many, points each, points. The Leaderboard's breakdown under a name. */
export function pointsLines(r: PersonWeek, w: Weights, x: Extra = NO_EXTRA): { key: string; label: string; count: number; each: string; points: number }[] {
  const wa = r.whatsapp ?? 0;
  const goal = x.goalDays.email + x.goalDays.whatsapp;
  const did = w.didPer > 0 ? Math.floor(x.did / w.didPer) : 0;
  return [
    { key: "sent", label: "First messages sent (emails and WhatsApp)", count: r.sent + wa, each: `${w.sent}`, points: (r.sent + wa) * w.sent },
    { key: "followUps", label: "Follow-ups sent", count: x.followUps, each: `${w.followUps}`, points: x.followUps * w.followUps },
    { key: "fixed", label: "Agent drafts fixed", count: x.fixed, each: `${w.fixed}`, points: x.fixed * w.fixed },
    { key: "goalDays", label: "Days the send limit was reached (emails, WhatsApp)", count: goal, each: `${w.goalDays}`, points: goal * w.goalDays },
    { key: "replies", label: "Replies", count: r.replies, each: `${w.replies}`, points: r.replies * w.replies },
    { key: "meetings", label: "Meetings", count: r.meetings, each: `${w.meetings}`, points: r.meetings * w.meetings },
    { key: "clients", label: "Clients", count: r.clients, each: `${w.clients}`, points: r.clients * w.clients },
    { key: "bounced", label: "Emails that bounced", count: r.bounced ?? 0, each: `-${w.bounced}`, points: -(r.bounced ?? 0) * w.bounced },
    { key: "did", label: "Things done on Peek (Did)", count: x.did, each: w.didPer > 0 ? `1 per ${w.didPer}` : "0", points: did },
  ];
}

/** A person's points: every part of pointsLines added up. A WhatsApp message sent earns what an email sent does. */
export const pointsOf = (r: PersonWeek, w: Weights, x: Extra = NO_EXTRA) => pointsLines(r, w, x).reduce((t, l) => t + l.points, 0);
/** "12 emails · 4 WhatsApp": the sends, emails and WhatsApp apart; just the email count when there is no WhatsApp send. */
export const sendsLabel = (r: { sent: number; whatsapp?: number }) => (r.whatsapp ? `${r.sent} emails · ${r.whatsapp} WhatsApp` : String(r.sent));

/** Everyone but the owner, most points first. Equal points share a rank (1, 2, 2, 4); ties list the most clients,
 *  then meetings, then replies first, then by name. */
export function standings(rows: PersonWeek[], w: Weights, extras: Map<string, Extra> = new Map()): Standing[] {
  const sorted = rows
    .filter((r) => r.role !== "owner")
    .map((r) => {
      const extra = extras.get(r.userId) ?? NO_EXTRA;
      return { ...r, extra, points: pointsOf(r, w, extra), rank: 0 };
    })
    .sort((a, b) => b.points - a.points || b.clients - a.clients || b.meetings - a.meetings || b.replies - a.replies || a.name.localeCompare(b.name));
  sorted.forEach((r, i) => (r.rank = i && r.points === sorted[i - 1].points ? sorted[i - 1].rank : i + 1));
  return sorted;
}

/** The first day of this month, in the company's zone when `tz` is given. */
export const monthStartDate = (now = new Date(), tz?: string | null) => dayStartOf(`${dayIn(now, tz).slice(0, 7)}-01`, tz);
