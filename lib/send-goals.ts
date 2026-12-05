// Send limits per person: the most first emails and WhatsApp messages (follow-ups count too)
// a person may send a day (5 and 3 unless the owner changes them in Settings → Rates), and optionally a week. A goal is a target, not a limit:
// the pack fills to ten whatever was sent today, and
// Mark sent is never refused for the count; the Clock shows how far each person is. The day is the company's local day
// (settings.timezone; the server's clock when unset).
//
// A send counts for the person who marked it, on the day they marked it: the lead's History step that set Email Sent (or
// WhatsApp msg sent), by them, today, on a lead still marked sent (an undo frees the slot). Leads → Mark already sent
// records sends made before, so its steps carry ALREADY_SENT_SOURCE and never count.
// Pure (the pack's client side imports it); the queries are in lib/send-goals-db.ts.
import type { PersonGoals, TenantSettings } from "./db/schema";
import { WHATSAPP_SENT_MARK as WHATSAPP_SENT } from "./activity";

export const DEFAULT_EMAIL_GOAL = 5;
export const DEFAULT_WHATSAPP_GOAL = 3;
export const ALREADY_SENT_SOURCE = "peek:mark-already-sent";
const MAX_GOAL = 200;
export const MAX_WEEKLY_GOAL = 1000;

export type Channel = "email" | "whatsapp";
export type Goals = { email: number; whatsapp: number };
/** A person's sends against their limit: today's, and the week's when a weekly limit is set; `left` is the smaller room. */
export type Budget = { sent: number; goal: number; left: number; week?: { sent: number; goal: number } };

/** The daily goals: the company's (the owner's numbers, else 5 emails and 3 WhatsApp messages), or with `userId` that
 *  person's own where the owner set one (Settings → Rates, each person's goals). */
export function goalsOf(settings: TenantSettings | null | undefined, userId?: string | null): Goals {
  const ok = (n: unknown, d: number) => (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_GOAL ? n : d);
  const company = { email: ok(settings?.sendGoals?.email, DEFAULT_EMAIL_GOAL), whatsapp: ok(settings?.sendGoals?.whatsapp, DEFAULT_WHATSAPP_GOAL) };
  const own = userId ? settings?.sendGoals?.people?.[userId] : undefined;
  return own ? { email: ok(own.email, company.email), whatsapp: ok(own.whatsapp, company.whatsapp) } : company;
}

/** A goal from the Settings form: a whole number 0 to `max` (200 a day), else undefined (the default). */
export function goalFromForm(v: unknown, max = MAX_GOAL): number | undefined {
  const t = String(v ?? "").trim();
  const n = Number(t);
  return t && Number.isInteger(n) && n >= 0 && n <= max ? n : undefined;
}

export type WeeklyGoals = { email: number | null; whatsapp: number | null };
/** The owner's weekly goals per person, each null when not set; with `userId`, that person's own where set. */
export function weeklyGoalsOf(settings: TenantSettings | null | undefined, userId?: string | null): WeeklyGoals {
  const ok = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_WEEKLY_GOAL ? n : null);
  const company = { email: ok(settings?.sendGoals?.weeklyEmail), whatsapp: ok(settings?.sendGoals?.weeklyWhatsapp) };
  const own = userId ? settings?.sendGoals?.people?.[userId] : undefined;
  return own ? { email: ok(own.weeklyEmail) ?? company.email, whatsapp: ok(own.weeklyWhatsapp) ?? company.whatsapp } : company;
}

/** Each person's own goals from the Settings form (fields `<field>:<userId>`), for these people only; a person with none
 *  set is left out, so the company's goals apply to them. */
export function personGoalsFromForm(form: { get: (k: string) => unknown }, userIds: string[]): Record<string, PersonGoals> {
  const out: Record<string, PersonGoals> = {};
  for (const id of userIds) {
    const g: PersonGoals = {
      email: goalFromForm(form.get(`email:${id}`)),
      whatsapp: goalFromForm(form.get(`whatsapp:${id}`)),
      weeklyEmail: goalFromForm(form.get(`weeklyEmail:${id}`), MAX_WEEKLY_GOAL),
      weeklyWhatsapp: goalFromForm(form.get(`weeklyWhatsapp:${id}`), MAX_WEEKLY_GOAL),
    };
    const set = Object.fromEntries(Object.entries(g).filter(([, v]) => v !== undefined)) as PersonGoals;
    if (Object.keys(set).length) out[id] = set;
  }
  return out;
}

/** One person's goal for a period: on a week, the weekly goal when one is set; else the daily goal × the working days so far. */
export const periodGoal = (daily: number, weekly: number | null, week: boolean, days: number) => (week && weekly !== null ? weekly : daily * days);

/** True for a time zone name the runtime knows ("Europe/Berlin", "UTC"). */
export function validTimeZone(tz: unknown): boolean {
  if (typeof tz !== "string" || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** How far `tz`'s wall clock is ahead of UTC at `at`, in ms. */
function offsetMs(at: Date, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The company's day `now` falls in, as YYYY-MM-DD. */
export function dayIn(now: Date, tz?: string | null): string {
  if (!tz || !validTimeZone(tz)) return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** 00:00 of the company's day `now` falls in (the server's local midnight when no valid time zone is set). */
export function dayStartIn(now: Date, tz?: string | null): Date {
  if (!tz || !validTimeZone(tz)) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const [y, m, d] = dayIn(now, tz).split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  // twice, so a midnight next to a daylight-saving change lands right
  let at = guess - offsetMs(new Date(guess), tz);
  at = guess - offsetMs(new Date(at), tz);
  return new Date(at);
}

/** Working days (Monday to Friday) from `from` up to and including the day of `now`. */
export function workingDaysSoFar(from: Date, now: Date): number {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  let n = 0;
  while (d.getTime() <= now.getTime()) {
    if (d.getDay() !== 0 && d.getDay() !== 6) n++;
    d.setDate(d.getDate() + 1);
  }
  return n;
}

/** The plain line under the pack for everyone, from the live settings. */
export function goalLine(g: Goals): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  return `Your daily limit: ${n(g.email, "email", "emails")} and ${n(g.whatsapp, "WhatsApp message", "WhatsApp messages")}, set by the owner. Sending stops there, so no mailbox or number gets marked as spam.`;
}

/** The banner after the owner changes the goals: shown to each person until they dismiss it (view_prefs goals_seen). */
export function goalsChanged(settings: TenantSettings | null | undefined, seen: string | null | undefined): { at: string; text: string } | null {
  const at = settings?.sendGoals?.changedAt;
  if (!at || at === seen) return null;
  const g = goalsOf(settings);
  return { at, text: `The owner changed the daily goals to ${g.email} email${g.email === 1 ? "" : "s"} and ${g.whatsapp} WhatsApp message${g.whatsapp === 1 ? "" : "s"}.` };
}

/** The line shown when the day's limit is reached: the pack waits and Mark sent is refused until the next day. */
export function doneLine(goal: number): string {
  return `Today's limit of ${goal} is reached. Send no more today: your pack waits for tomorrow.`;
}

/** Why one more send on `channel` is refused, from the person's budget (lib/send-goals-db.ts todayOf); "" while there is room. */
export function limitLine(channel: Channel, b: Budget): string {
  if (b.left > 0) return "";
  const what = (n: number) => (channel === "email" ? `${n} email${n === 1 ? "" : "s"}` : `${n} WhatsApp message${n === 1 ? "" : "s"}`);
  if (b.week && b.week.sent >= b.week.goal && b.sent < b.goal) return `This week's limit of ${what(b.week.goal)} is reached. Do not send this one: sending opens again next week.`;
  return `Today's limit of ${what(b.goal)} is reached. Do not send this one: sending opens again tomorrow.`;
}

export const budgetOf = (sent: number, goal: number): Budget => ({ sent, goal, left: Math.max(0, goal - sent) });

/** Which sends a person's edit makes: Email Sent and WhatsApp msg sent (the drawer's steps, the queue's "I sent it"). */
export function sendsIn(fields: Record<string, unknown>): Channel[] {
  const out: Channel[] = [];
  const status = typeof fields.status === "string" ? fields.status : null;
  if (fields.email_status === "Email Sent" || status === "Email Sent") out.push("email");
  if (fields.whatsapp_status === WHATSAPP_SENT || status === WHATSAPP_SENT) out.push("whatsapp");
  return out;
}
