// The lead panel's status: one labelled progress line per channel, showing where the lead stands and what
// can come next. It adds no rule of its own: what can be pressed, and what a press writes, are lib/lead-workflow.ts's steps
// (and "Follow-up sent", the Follow up tab's own press). A Meeting or a Paid counts the steps before it as reached, as the
// scoreboard does; a follow-up is reached only by its own record, so an answer with none leaves Follow up skipped. Pure, tested.
import { FOLLOW_UP_DAYS } from "./follow-up-drafts";
import { emailSteps, whatsappSteps, type Step } from "./lead-workflow";

export type NodeState = "done" | "current" | "next" | "later" | "stopped" | "skipped";
export type TrackNode = { key: string; label: string; state: NodeState; step?: Step };
export type TrackClear = { field: "email_status" | "result" | "whatsapp_status"; label: string; what: string };
export type TrackChannel = "email" | "whatsapp";
export type Track = { channel: TrackChannel; label: string; nodes: TrackNode[]; more: Step[]; clears: TrackClear[]; note: string | null };
/** What the lead's row does not say: follow-ups sent on each channel, and the channel an answer is recorded for. */
export type TrackExtra = { followUps?: Partial<Record<TrackChannel, number>>; answeredOn?: TrackChannel | null };

const READY = "Ready to Send Email";
const SENT = "Email Sent";
const LEVEL: Record<string, number> = { Replied: 1, Meeting: 2, Client: 3 };
const STOPPED: Record<string, string> = { "Not interested": "Lost", Bounced: "Bounced" };
const WA_ASKED = "Waiting response for WhatsApp verification";
const WA_VERIFIED = "WhatsApp Verified";
const WA_SENT = "WhatsApp msg sent";
const WA_FALSE = "False Whatsapp Number";
const WA_LEVEL: Record<string, number> = { [WA_ASKED]: 1, [WA_VERIFIED]: 2, [WA_SENT]: 3 };
const MAX_FOLLOW_UPS = FOLLOW_UP_DAYS.length;

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

type Path = { key: string; label: string; reached: boolean; follow?: boolean };
/** The path's nodes from what was reached and what can be pressed now; the last one reached is the current one. A step the lead
 *  went past without is skipped, never done. */
function nodesOf(path: Path[], steps: Step[], answered: boolean): TrackNode[] {
  let last = -1;
  path.forEach((p, i) => {
    if (p.reached) last = i;
  });
  return path.map((p, i) => {
    const step = steps.find((s) => s.key === p.key);
    if (p.reached) return { key: p.key, label: p.label, state: i === last ? "current" : "done" };
    if (p.follow && (answered || i < last)) return { key: p.key, label: p.label, state: "skipped" };
    return step ? { key: p.key, label: p.label, state: "next", step } : { key: p.key, label: p.label, state: "later" };
  });
}

/** The follow-up step: the record the Follow up tab's button makes, and the count of it. */
function followNode(channel: TrackChannel, n: number): Path {
  return { key: `follow:${channel}`, label: n ? `Follow up ${n} of ${MAX_FOLLOW_UPS}` : "Follow up", reached: n > 0, follow: true };
}
function followStep(channel: TrackChannel, l: Record<string, unknown>, extra: TrackExtra): Step[] {
  const result = text(l.result);
  const open = !result || result === "Emailed" || result === "Not contacted";
  const total = (extra.followUps?.email ?? 0) + (extra.followUps?.whatsapp ?? 0);
  return open && total < MAX_FOLLOW_UPS ? [{ key: `follow:${channel}`, label: "Follow-up sent", fields: {}, tone: "go", followUp: channel }] : [];
}

/** The channel a lead's one Result shows on: the one it is recorded for, else email when it was emailed, else the one used. */
export function answerChannel(l: Record<string, unknown>, extra: TrackExtra): TrackChannel {
  const mailed = text(l.email_status) === SENT;
  const messaged = text(l.whatsapp_status) === WA_SENT;
  if (mailed && messaged) return extra.answeredOn ?? "email";
  return messaged ? "whatsapp" : "email";
}

const answerPath = (level: number): Path[] => [
  { key: "result:Replied", label: "Replied", reached: level >= 1 },
  { key: "result:Meeting", label: "Meeting", reached: level >= 2 },
  { key: "result:Client", label: "Paid", reached: level >= 3 },
];
const RESULT_CLEAR: TrackClear = { field: "result", label: "Clear result", what: "Result" };

function emailTrack(l: Record<string, unknown>, now: Date, extra: TrackExtra): Track {
  const status = text(l.email_status);
  const result = text(l.result);
  const mine = answerChannel(l, extra) === "email";
  const level = mine ? (LEVEL[result] ?? 0) : 0;
  const stop = mine ? STOPPED[result] : undefined;
  const all = emailSteps(l, now);
  const steps = [...(mine ? all : all.filter((s) => !s.key.startsWith("result:") || s.key === "result:Bounced")), ...(status === SENT ? followStep("email", l, extra) : [])];
  const first: Path[] = [
    { key: "email:ready", label: "Ready", reached: status === READY || status === SENT },
    { key: "email:sent", label: "Sent", reached: status === SENT },
    followNode("email", extra.followUps?.email ?? 0),
  ];
  const answered = !!stop || level > 0;
  const nodes = stop
    ? [...nodesOf(first, [], answered), { key: `stop:${result}`, label: stop, state: "stopped" as const }]
    : nodesOf([...first, ...answerPath(level)], steps, answered);
  const onPath = new Set(nodes.map((n) => n.key));
  const clears: TrackClear[] = [];
  if (result && mine) clears.push(RESULT_CLEAR);
  if (status) clears.push({ field: "email_status", label: "Clear email status", what: "Email status" });
  // a value the line cannot place is still shown, so nothing on the lead is hidden
  const odd = [
    status && status !== READY && status !== SENT ? status : "",
    result && mine && result !== "Not contacted" && !LEVEL[result] && !stop && !(result === "Emailed" && status === SENT) ? result : "",
  ].filter(Boolean);
  return {
    channel: "email",
    label: "Email",
    nodes,
    more: steps.filter((s) => !onPath.has(s.key)),
    clears,
    note: odd.length ? odd.join(" · ") : null,
  };
}

function whatsappTrack(l: Record<string, unknown>, now: Date, extra: TrackExtra): Track | null {
  const status = text(l.whatsapp_status);
  if (!l.whatsapp && !status) return null;
  const result = text(l.result);
  const sent = status === WA_SENT;
  const mine = answerChannel(l, extra) === "whatsapp";
  const level = WA_LEVEL[status] ?? 0;
  const reached = mine ? (LEVEL[result] ?? 0) : 0;
  const stop = mine ? STOPPED[result] : undefined;
  // sent on both, the answer recorded on WhatsApp: its next answer steps are pressed here (Bounced is an email's only)
  const moved = mine && text(l.email_status) === SENT ? emailSteps(l, now).filter((s) => s.key.startsWith("result:") && s.key !== "result:Bounced") : [];
  const steps = [...whatsappSteps(l, now), ...moved, ...(sent ? followStep("whatsapp", l, extra) : [])];
  const answered = !!stop || reached > 0;
  const first: Path[] = [
    { key: `wa:${WA_VERIFIED}`, label: "Verified", reached: level >= 2 },
    { key: `wa:${WA_SENT}`, label: "Sent", reached: level >= 3 },
    followNode("whatsapp", extra.followUps?.whatsapp ?? 0),
  ];
  const nodes =
    status === WA_FALSE
      ? [{ key: `stop:${WA_FALSE}`, label: "False number", state: "stopped" as const }]
      : stop
        ? [...nodesOf(first, [], answered), { key: `stop:${result}`, label: stop, state: "stopped" as const }]
        : nodesOf([...first, ...answerPath(reached)], steps, answered);
  const onPath = new Set(nodes.map((n) => n.key));
  const clears: TrackClear[] = [...(result && mine && !!(LEVEL[result] || STOPPED[result]) ? [RESULT_CLEAR] : []), ...(status ? [{ field: "whatsapp_status" as const, label: "Clear WhatsApp status", what: "WhatsApp status" }] : [])];
  return {
    channel: "whatsapp",
    label: "WhatsApp",
    nodes,
    more: steps.filter((s) => !onPath.has(s.key)),
    clears,
    note: status === WA_ASKED ? "Asked to verify" : status && !level && status !== WA_FALSE ? status : null,
  };
}

export function leadTracks(l: Record<string, unknown>, now = new Date(), extra: TrackExtra = {}): Track[] {
  const wa = whatsappTrack(l, now, extra);
  return wa ? [emailTrack(l, now, extra), wa] : [emailTrack(l, now, extra)];
}
