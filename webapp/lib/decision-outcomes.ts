// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { LINES, OLD_NAMES } from "./ext-team.ts";
export type Outcome = { value: string; label: string; line: string };

/** A template: the Validator reads Approve or Decline. */
export const TEMPLATE_OUTCOMES: Outcome[] = [
  { value: "Approve", label: "Use this template", line: "The Writer uses it for this group and redoes the leads it counted." },
  { value: "Decline", label: "Don't use it", line: "Nothing changes, and this wording is not proposed again." },
];

export function templateQuestion(t: { by: string; channel: string; count: number; group: string }): string {
  const channel = t.channel === "whatsapp" ? "WhatsApp " : t.channel ? `${t.channel} ` : "";
  const leads = t.count ? `the ${t.count.toLocaleString("en-US")} ${t.group} leads` : t.group ? `the ${t.group} leads` : "this group";
  return `Use ${t.by ? `${t.by}'s` : "this"} ${channel}template for ${leads}?`;
}

export const PERSONA_OUTCOMES: { keep: Outcome; revert: Outcome } = {
  keep: { value: "done", label: "Keep the new text", line: "The persona stays as it is now." },
  revert: { value: "revert", label: "Put the old text back", line: "The earlier text is written back into the persona." },
};

/** The CEO's roster proposal: its yes depends on the action; its no is the same for all. */
export function rosterOutcomes(action: string, name: string, newName = ""): { yes: Outcome; no: Outcome } {
  const yes: Record<string, [string, string]> = {
    start: [`Start ${name}`, `${name} starts now.`],
    stop: [`Stop ${name}`, `${name} stops now.`],
    rename: [`Rename to ${newName || "the new name"}`, "The member takes the new name."],
    create: [`Create ${name}`, "The new member is added from this draft."],
    retire: [`Retire ${name}`, `${name} leaves the team.`],
  };
  const [label, line] = yes[action] ?? ["Approve", "The CEO's proposal is carried out."];
  return { yes: { value: "approve", label, line }, no: { value: "decline", label: "Leave it", line: "Nothing changes. The CEO is told, with your note." } };
}

export const FORGE_OUTCOMES: Outcome[] = [
  { value: "build", label: "Build", line: LINES.forgeBuild },
  { value: "no", label: "No", line: "The member reads your note (a note is required)." },
];

/** The engine's billing bench: it acts on exactly these two stored answers (ramen/common/billing_watch.py), so they stay. */
export const BILLING_OUTCOMES: Outcome[] = [
  { value: "Still free: use it again", label: "Still free: use it again", line: "The Team can call this provider again." },
  { value: "Keep it off", label: "Keep it off", line: "Nobody calls this provider until you change this." },
];
/** The value of the Reject column on a proposal; the stored choice is REJECTED. */
export const REJECT = "__reject";
export const REJECTED = "Rejected";

type Question = { options: string[]; recommended: string; why: string; outcome: string; from: string };
export type QuestionShape =
  | { shape: "none" }
  | { shape: "billing"; answers: Outcome[] }
  | { shape: "proposal"; option: string; why: string; others: string[]; answers: Outcome[] }
  | { shape: "open"; options: string[] };

const askerOf = (from: string) => (!from || OLD_NAMES.includes(from) ? LINES.asker : from);

export function questionShape(d: Question): QuestionShape {
  if (!d.options.length) return { shape: "none" };
  if (d.options.length === 2 && BILLING_OUTCOMES.every((o, i) => o.value === d.options[i])) return { shape: "billing", answers: BILLING_OUTCOMES };
  if (!d.recommended || !d.options.includes(d.recommended)) return { shape: "open", options: d.options };
  return {
    shape: "proposal", option: d.recommended, why: d.why, others: d.options.filter((o) => o !== d.recommended),
    answers: [
      { value: d.recommended, label: `Approve ${d.recommended}`, line: d.outcome || LINES.proposalSaved },
      { value: REJECT, label: "Reject", line: `Nothing changes. Your note goes back to ${askerOf(d.from)}.` },
    ],
  };
}

/** The line shown after a click. */
export const saidLine = (o: { label: string; line: string }) => `Saved: ${o.label}. ${o.line}`;
