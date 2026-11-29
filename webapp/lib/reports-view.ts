// What the Reports page says about its own files: the honest "since" labels, how old
// each section is, the clean-up inventory's closed line, and whether a report has nothing to show. Pure, for the page and
// its test.
import type { Block } from "./report-md";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 24 * 3600e3;

function parts(v: unknown): { at: number; month: string; day: number; clock: string } | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(v);
  if (!m) return null;
  const [y, mo, d, h, mi] = [+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0)];
  const t = new Date(y, mo - 1, d, h, mi);
  if (t.getFullYear() !== y || t.getMonth() !== mo - 1 || t.getDate() !== d || t.getHours() !== h || t.getMinutes() !== mi) return null;
  return { at: t.getTime(), month: MONTHS[mo - 1], day: d, clock: m[4] ? `${m[4]}:${m[5]}` : "" };
}

/** The team's two counts run from the snapshot in `sent_since`, so they say so; without it, today's labels and note stay. */
export function sinceLabels(since: unknown): { sent: string; replies: string; keepNote: boolean } {
  const p = parts(since);
  if (!p) return { sent: "Sent this week", replies: "Replies this week", keepNote: true };
  const from = `${p.month} ${p.day}`;
  return { sent: `Sent since ${from}`, replies: `Replies since ${from}`, keepNote: false };
}

export function reportTime(md: string): string {
  const first = md.split("\n").find((l) => l.startsWith("# ")) ?? "";
  return /\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?/.exec(first)?.[0] ?? "";
}

export function ageOf(at: unknown, now = Date.now()): { asOf: string; old: string } | null {
  const p = parts(at);
  if (!p) return null;
  const days = Math.floor((now - p.at) / DAY_MS);
  return { asOf: `as of ${p.month} ${p.day}${p.clock ? `, ${p.clock}` : ""}`, old: days >= 1 ? `${days} day${days === 1 ? "" : "s"} old` : "" };
}

export function cleanupSummary(md: string, blocks: Block[]): string {
  const p = parts(reportTime(md));
  const n = blocks.reduce((sum, b) => sum + (b.kind === "table" ? b.rows.length : 0), 0);
  return `Clean-up inventory${p ? ` (${p.month} ${p.day})` : ""}: ${n} item${n === 1 ? "" : "s"}`;
}

/** A report whose whole finding is "None.": no table and no list. */
export const isEmptyReport = (blocks: Block[]) =>
  !blocks.some((b) => b.kind === "table" || b.kind === "li") && blocks.some((b) => b.kind === "p" && b.text.trim() === "None.");

// ---- Batch 3: what needs a look, the lanes today, shorter model names, and only the columns that have data

export type AttentionItem = { key: string; text: string; href: string };

/** One line per thing that needs a look, only from what the page already reads: a bot at 50% or more refused, each LOOP:
 *  line of the refusal report, and a model provider marked failing. */
export function attentionItems(blocks: Block[], providers: { host: string; label: string; ok: boolean | null; dot: boolean }[]): AttentionItem[] {
  const out: AttentionItem[] = [];
  const table = blocks.find((b): b is Extract<Block, { kind: "table" }> => b.kind === "table" && b.head.includes("Bot") && b.head.includes("Share"));
  if (table) {
    const bot = table.head.indexOf("Bot"), share = table.head.indexOf("Share");
    for (const r of table.rows) {
      const n = parseInt(r[share] ?? "", 10);
      if (n >= 50) out.push({ key: `bot:${r[bot]}`, text: `${r[bot]}: ${n}% refused`, href: "#refusals" });
    }
  }
  let section = "";
  blocks.forEach((b, i) => {
    if (b.kind === "h2") section = b.text;
    const loop = b.kind === "li" ? /^LOOP:\s*(.+)$/.exec(b.text) : null;
    if (loop) out.push({ key: `loop:${i}`, text: `${section ? `${section}: ` : ""}${loop[1]}`, href: "#refusals" });
  });
  for (const p of providers) if (p.dot && p.ok === false) out.push({ key: `provider:${p.host}`, text: `${p.label}: failing`, href: "#team" });
  return out;
}

/** The strip's one quiet line: an old or missing report cannot say that all is well. */
export function quietLine(hasReport: boolean, old: string): string {
  if (!hasReport) return "No refusal report to read yet";
  return old ? `Nothing in the last report (${old})` : "Nothing needs you right now";
}

/** "api.z.ai/glm-4.5-flash" as its model and its provider. */
export function modelParts(name: string): { short: string; provider: string } {
  const at = name.indexOf("/");
  return at > 0 && at < name.length - 1 ? { short: name.slice(at + 1), provider: name.slice(0, at) } : { short: name, provider: "" };
}

export type LaneList = { lane: string; label: string; total: number; rows: { model: string; short: string; provider: string; calls: number; share: number }[] };

/** Today's calls as one small list per lane, in the order given (quality first), each row's share of its lane. */
export function laneLists(lanes: { lane: string; model: string; calls: number }[]): LaneList[] {
  const out: LaneList[] = [];
  for (const l of lanes) {
    let list = out.find((x) => x.lane === l.lane);
    if (!list) out.push((list = { lane: l.lane, label: l.lane.charAt(0).toUpperCase() + l.lane.slice(1), total: 0, rows: [] }));
    list.total += l.calls;
    list.rows.push({ model: l.model, ...modelParts(l.model), calls: l.calls, share: 0 });
  }
  for (const list of out) for (const r of list.rows) r.share = list.total ? r.calls / list.total : 0;
  return out;
}

type Logged = { judgeYes: number | null; judgeNo: number | null; disagree: number | null; redoRate: number | null };

/** Which of the optional columns have a value in any row, and the line under the table for those that do not. */
export function loggedColumns(models: Logged[]): { judge: boolean; disagree: boolean; redo: boolean; hiddenLine: string } {
  const judge = models.some((m) => m.judgeYes !== null || m.judgeNo !== null);
  const disagree = models.some((m) => m.disagree !== null);
  const redo = models.some((m) => m.redoRate !== null);
  const hidden = [!judge && "Judge", !disagree && "second-opinion", !redo && "redo"].filter(Boolean) as string[];
  const names = hidden.length > 1 ? `${hidden.slice(0, -1).join(", ")} and ${hidden[hidden.length - 1]}` : (hidden[0] ?? "");
  const line = names.charAt(0).toUpperCase() + names.slice(1);
  return { judge, disagree, redo, hiddenLine: !hidden.length ? "" : hidden.length === 1 ? `${line} column appears once its source logs the model.` : `${line} columns appear once their sources log the model.` };
}
