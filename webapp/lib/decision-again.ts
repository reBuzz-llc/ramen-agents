// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { BILLING_OUTCOMES, questionShape, REJECT, REJECTED, TEMPLATE_OUTCOMES, type Outcome } from "./decision-outcomes.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { LINES } from "./ext-team.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { noticeAgain } from "./ext-notice-kinds.ts";

/** An earlier answer the item keeps when a new one replaces it. */
export type Earlier = { status: string; choice: string; note: string; decided_at: string; replaced_at: string };

type Item = {
  byRule?: boolean;
  undoUntil?: string;
  undoneAt?: string;
  revertedAt?: string;
  kind: string;
  status: string;
  options: string[];
  recommended: string;
  why: string;
  outcome: string;
  from: string;
  choice: string;
  note: string;
  decided_at: string;
  template: { peek: string } | null;
};

export type Again = { kind: "none" } | { kind: "off"; why: string } | { kind: "on"; chose: string; line: string; answers: Outcome[] | null; note?: string };

export const TEMPLATE_AGAIN_APPROVE = "It becomes the template for this group, replacing any in force, and the leads it counted go on the Writer's redo list.";
export const NOT_YET_ON_PEEK = "Goes to Peek at the next sweep; you can still change it.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dayWord(iso: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso);
  const month = m ? MONTHS[Number(m[1]) - 1] : undefined;
  return m && month ? `${month} ${Number(m[2])}` : iso;
}

/** The earlier answer in words: the option, "Reject", "Done", or the note when it was answered in words. */
export function answerWord(a: { status: string; choice: string; note: string }): string {
  if (a.status === "done") return "Done";
  if (a.choice === REJECTED) return "Reject";
  if (a.choice) return a.choice;
  return a.note ? `“${a.note}”` : "an answer";
}

const CLEAR = BILLING_OUTCOMES[0].value;

/** Whether this decided item offers Think again, and if so the line above its card and its answers (null: answered in words). */
export function againOf(d: Item, now = Date.now()): Again {
  if (d.status !== "decided" && d.status !== "done") return { kind: "none" };
  const on = d.decided_at ? dayWord(d.decided_at) : "an earlier day";
  if (d.template && d.byRule) {
    if (d.revertedAt) return { kind: "off", why: `Undone, ${dayWord(d.revertedAt)} ${d.revertedAt.slice(11, 16)}.` };
    // undone here, not yet reverted: Approve cancels the Undo
    if (d.choice === "Decline")
      return { kind: "on", chose: `Undone on ${dayWord(d.undoneAt || d.decided_at)}; the Validator takes it back at its next sweep.`, line: KEEP_LINE, answers: TEMPLATE_OUTCOMES.filter((o: Outcome) => o.value === "Approve").map((o: Outcome) => ({ ...o, label: "Keep it", line: KEEP_LINE })) };
    if (!d.undoUntil || localStamp(now) >= d.undoUntil) return { kind: "off", why: `Applied by rule on ${on}; the week to undo it ended on ${dayWord(d.undoUntil || on)}.` };
    return { kind: "on", chose: `Applied by rule on ${on}: it passed every writing rule.`, line: UNDO_LINE, answers: TEMPLATE_OUTCOMES.filter((o: Outcome) => o.value === "Decline").map((o: Outcome) => ({ ...o, label: "Undo", line: UNDO_LINE })) };
  }
  if (d.template) {
    const peek = d.template.peek;
    if (peek === "approved" || peek === "declined" || peek === "one_off") return { kind: "off", why: `Sent to Peek on ${on}: a change needs a new proposal.` };
    if (peek !== "open" || (d.choice !== "Approve" && d.choice !== "Decline")) return { kind: "none" }; // replaced on Peek, or never answered here
    if (d.choice === "Approve") return { kind: "off", why: "Goes to Peek at the next sweep. An Approve is not changed here; once it is on Peek, a change needs a new proposal." };
    return {
      kind: "on", chose: `You chose ${answerWord(d)} on ${on}.`, line: NOT_YET_ON_PEEK, note: NOT_YET_ON_PEEK,
      answers: TEMPLATE_OUTCOMES.map((o: Outcome) => (o.value === "Approve" ? { ...o, line: TEMPLATE_AGAIN_APPROVE } : o)),
    };
  }
  const notice = noticeAgain(d, on); // a notice-like item (lib/ext-notice-kinds.ts)
  if (notice) return notice;
  if (d.kind) return { kind: "none" }; // a kind this rule does not know: nothing is asked again
  const q = questionShape(d);
  if (q.shape === "none") return { kind: "none" };
  const chose = `You chose ${answerWord(d)} on ${on}.`;
  if (q.shape === "billing") {
    if (d.choice === CLEAR) return { kind: "off", why: `Already done on ${on}: this provider is in use again. A new bench asks again.` };
    return { kind: "on", chose, line: "", answers: q.answers.map((o) => (o.value === CLEAR ? { ...o, line: "Approve now puts this provider back in use." } : o)) };
  }
  return {
    kind: "on", chose, answers: q.shape === "proposal" ? q.answers : null,
    line: LINES.againSaved,
  };
}

export const UNDO_LINE = "Undo puts back the template this one replaced (or the Writer's neutral wording), takes its leads off the redo list, and redrafts on the Writer's next pass the drafts already rewritten from it, except any a person has edited.";
export const KEEP_LINE = "Keep it cancels the Undo before the Validator's next sweep: the template stays in force.";
const localStamp = (t: number) => {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/** The column that repeats the earlier answer is off: a second click on it would change nothing. */
export const sameAsBefore = (was: string) => (o: Outcome) => o.value === was || (was === REJECTED && o.value === REJECT);

export function changedLine(earlier: Earlier[]): string {
  const last = earlier.at(-1);
  return last ? `changed on ${dayWord(last.replaced_at)}, was ${answerWord(last)}` : "";
}
