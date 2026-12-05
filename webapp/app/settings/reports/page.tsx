import { readFile } from "node:fs/promises";
import path from "node:path";
import { BOTS_DIR } from "@/lib/bots";
import { parseOkr } from "@/lib/family-stats";
import { providerStrip, type Provider } from "@/lib/health";
import { judgeText, lanesToday, parseModelsQuality, pct } from "@/lib/models-quality";
import { parseReport, type Block } from "@/lib/report-md";
import { type AttentionItem, type LaneList, ageOf, attentionItems, cleanupSummary, isEmptyReport, laneLists, loggedColumns, modelParts, quietLine, reportTime, sinceLabels } from "@/lib/reports-view";
import KeyResults from "../../key-results";
import { SettingsPage } from "../../settings-ui";
import SortableTable from "../../sortable-table";
import OpenOnHash from "./open-on-hash";
import { staleLine, teamNumbersFresh } from "@/lib/team-numbers";
import { EmptyNote } from "../../ui";

export const metadata = { title: "Reports · Settings" };
export const dynamic = "force-dynamic";

const SHARED = path.join(BOTS_DIR, "common-data", "shared-state");
const read = (p: string) => readFile(/*turbopackIgnore: true*/ p, "utf8").catch(() => "");

export default async function ReportsPage() {
  const [team, okr, calls, report, dupes, cleanup] = await Promise.all([
    read(path.join(SHARED, "team-numbers.json")),
    read(path.join(BOTS_DIR, "common-data", "botBox", "routed", "the-ceo", "okr-week.md")),
    read(path.join(SHARED, "model_calls.json")),
    read(path.join(SHARED, "refusal-report.md")),
    read(path.join(SHARED, "package-near-duplicates.md")),
    read(path.join(SHARED, "cleanup-inventory.md")),
  ]);
  const quality = await read(path.join(SHARED, "models-quality.json")).then((t) => {
    try {
      return parseModelsQuality(JSON.parse(t));
    } catch {
      return null;
    }
  });
  let lanes: ReturnType<typeof lanesToday> = [];
  try {
    lanes = lanesToday(JSON.parse(calls));
  } catch {
    /* no ledger */
  }
  let t: Record<string, unknown> = {};
  try {
    t = JSON.parse(team) as Record<string, unknown>;
  } catch {
    /* not written yet */
  }
  const fresh = teamNumbersFresh(t.at);
  const n = (k: string) => (typeof t[k] === "number" ? (t[k] as number) : null);
  const kr = parseOkr(okr);
  const since = sinceLabels(t.sent_since); //these counts run from a snapshot, not from Monday
  const dupeBlocks = parseReport(dupes);
  const dupeAge = ageOf(reportTime(dupes));
  const cleanupBlocks = parseReport(cleanup);
  const cleanupAge = ageOf(reportTime(cleanup));
  const providers = providerStrip(calls);
  const reportBlocks = parseReport(report);
  const attention = attentionItems(reportBlocks, providers);
  const reportAge = ageOf(reportTime(report));
  const cols = loggedColumns(quality?.models ?? []);
  const anyLogged = cols.judge || cols.disagree || cols.redo;
  return (
    <SettingsPage title="Reports" subtitle="The team's week and the Validator's reports, read-only" wrapSubtitle>
      <Attention items={attention} quiet={quietLine(!!report.trim(), reportAge?.old ?? "")} old={reportAge?.old ? reportAge.asOf : ""} />
      <section className="rounded-xl bg-panel px-4 py-3" aria-labelledby="team">
        <SectionHead id="team" title="Team" at={t.at} />
        {Object.keys(t).length && !fresh ? (
          <p className="mt-1 text-sm text-muted">{staleLine(t.at)}</p>
        ) : Object.keys(t).length ? (
          <dl className="mt-2 grid grid-cols-3 gap-3 text-sm">
            <Stat label="Drafts waiting" value={n("drafts_waiting")} />
            <Stat label={since.sent} value={n("sent_this_week") ?? n("sent_week")} />
            <Stat label={since.replies} value={n("replies_this_week") ?? n("replies_week")} />
          </dl>
        ) : (
          <p className="mt-1 text-sm text-muted">The Validator has not written team-numbers.json yet.</p>
        )}
        {typeof t.note === "string" && fresh && since.keepNote ? <p className="mt-1 text-xs text-muted">{t.note}</p> : null}
        {kr ? <KeyResults okr={kr} /> : null}
        <Providers list={providers} />
      </section>
      <section id="models" className="scroll-mt-24 rounded-xl bg-panel px-4 py-3" aria-labelledby="models-title">
        <SectionHead id="models-title" title="Models: which one does our work best" at={quality?.at} />
        <p className="mt-1 text-sm text-muted">
          The quality lane (writing, judging, the CEO&apos;s decisions) goes to the best-ranked free model with allowance left; bulk work to the
          one with the most left. Per model over {quality?.days ?? 7} days.{anyLogged ? " A dash means its source does not log the model yet." : ""}
        </p>
        {lanes.length ? <LanesToday lists={laneLists(lanes)} /> : null}
        {quality?.models.length ? (
          <>
          <ul className="mt-3 divide-y divide-line sm:hidden" aria-label="Models">
            {quality.models.map((m) => (
              <li key={`${m.lane}-${m.model}`} title={m.model} className="py-2 text-sm">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words text-ink">{modelParts(m.model).short}</span>
                  <span className="shrink-0 text-xs text-muted">{m.lane}</span>
                </span>
                <span className="block text-xs text-muted tabular-nums">
                  {m.written.toLocaleString("en-US")} written · {pct(m.refusedShare)} refused
                </span>
              </li>
            ))}
          </ul>
          <div className="-mx-4 mt-2 hidden overflow-x-auto px-4 sm:block">
            <SortableTable className={`w-full ${anyLogged ? "min-w-[52rem]" : "min-w-[36rem]"} text-sm tabular-nums`}>
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1.5 pr-3 font-medium">Model</th>
                  <th className="py-1.5 pr-3 font-medium">Lane</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Written</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Refused</th>
                  {cols.judge ? <th className="py-1.5 pr-3 text-right font-medium">Judge yes / no</th> : null}
                  {cols.disagree ? <th className="py-1.5 pr-3 text-right font-medium">Second opinion disagreed</th> : null}
                  {cols.redo ? <th className="py-1.5 pr-3 text-right font-medium">Redo rate</th> : null}
                  <th className="py-1.5 font-medium">Members</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {quality.models.map((m) => (
                  <tr key={`${m.lane}-${m.model}`}>
                    <td className="py-1.5 pr-3 text-ink" title={m.model} data-sort={modelParts(m.model).short}>
                      {modelParts(m.model).short}
                      {m.provider || modelParts(m.model).provider ? <span className="block text-xs text-muted">{m.provider || modelParts(m.model).provider}</span> : null}
                    </td>
                    <td className="py-1.5 pr-3">{m.lane}</td>
                    <td className="py-1.5 pr-3 text-right">{m.written.toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap" data-sort={m.refusedShare ?? ""}>
                      {pct(m.refusedShare)}
                      {m.refused ? <span className="text-xs text-muted"> ({m.refused})</span> : null}
                    </td>
                    {cols.judge ? (
                      <td className="py-1.5 pr-3 text-right" data-sort={m.judgeYes !== null && (m.judgeYes + (m.judgeNo ?? 0)) ? m.judgeYes / (m.judgeYes + (m.judgeNo ?? 0)) : ""}>
                        {judgeText(m)}
                      </td>
                    ) : null}
                    {cols.disagree ? <td className="py-1.5 pr-3 text-right">{m.disagree ?? "–"}</td> : null}
                    {cols.redo ? <td className="py-1.5 pr-3 text-right" data-sort={m.redoRate ?? ""}>{pct(m.redoRate)}</td> : null}
                    <td className="py-1.5 text-xs text-muted">
                      {Object.entries(m.members)
                        .sort((a, b) => b[1] - a[1])
                        .map(([k, n]) => `${k} ${n}`)
                        .join(", ") || "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
          {cols.hiddenLine ? <p className="mt-2 text-xs text-muted">{cols.hiddenLine}</p> : null}
          </>
        ) : (
          <EmptyNote className="mt-2">No model numbers yet: the Validator writes models-quality.json once a day.</EmptyNote>
        )}
      </section>
      <section className="rounded-xl bg-panel px-4 py-3" aria-labelledby="refusals">
        <SectionHead id="refusals" title="Refusal report" at={reportTime(report)} />
        {report.trim() ? <Report blocks={reportBlocks} /> : <EmptyNote className="mt-1">No refusal report yet.</EmptyNote>}
      </section>
      <section className="rounded-xl bg-panel px-4 py-3" aria-labelledby="near-duplicates">
        {isEmptyReport(dupeBlocks) ? (
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            {/* an old report cannot speak for today */}
            <h2 id="near-duplicates" className="text-sm text-muted">
              {dupeAge?.old ? "No near-duplicate packages in the last report" : "No near-duplicate packages today"}
            </h2>
            <Age age={dupeAge} />
          </div>
        ) : (
          <>
            <SectionHead id="near-duplicates" title="Near-duplicate packages" at={reportTime(dupes)} />
            {dupes.trim() ? <Report blocks={dupeBlocks} /> : <EmptyNote className="mt-1">No near-duplicate report yet.</EmptyNote>}
          </>
        )}
      </section>
      {cleanup.trim() ? (
        <section id="cleanup" className="scroll-mt-24 rounded-xl bg-panel px-4 py-3" aria-labelledby="cleanup-title">
          <details id="cleanup-details">
            <summary className="cursor-pointer">
              <h2 id="cleanup-title" className="inline text-lg font-semibold text-ink">
                {cleanupSummary(cleanup, cleanupBlocks)}
              </h2>
              {cleanupAge?.old ? <span className="ml-2 text-xs text-muted">{cleanupAge.old}</span> : null}
            </summary>
            <Report blocks={cleanupBlocks} />
          </details>
          <OpenOnHash hash="cleanup" target="cleanup-details" />
        </section>
      ) : null}
    </SettingsPage>
  );
}

function Attention({ items, quiet, old }: { items: AttentionItem[]; quiet: string; old: string }) {
  if (!items.length) {
    return (
      <section aria-label="Needs attention" className="rounded-xl bg-panel px-4 py-2.5 text-sm text-muted">
        {quiet}
      </section>
    );
  }
  return (
    <section aria-labelledby="attention" className="rounded-xl border-l-4 border-[#ff6600] bg-panel px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="attention" className="text-sm font-semibold text-ink">
          Needs attention ({items.length})
        </h2>
        {old ? <span className="text-xs text-muted">from the report {old}</span> : null}
      </div>
      <ul className="mt-1 grid gap-x-6 gap-y-0.5 text-sm lg:grid-cols-2">
        {items.map((i) => (
          <li key={i.key} className="min-w-0">
            <a href={i.href} className="block break-words text-ink underline decoration-line underline-offset-2 hover:decoration-[#ff6600]">
              {i.text}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Today's calls per lane: model, calls, and a thin bar for its share of that lane. */
function LanesToday({ lists }: { lists: LaneList[] }) {
  return (
    <div className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {lists.map((l) => (
        <div key={l.lane} className="min-w-0">
          <h3 className="text-xs font-semibold text-muted">
            {l.label} today <span className="font-normal tabular-nums">{l.total.toLocaleString("en-US")} calls</span>
          </h3>
          <ul className="mt-1 space-y-1">
            {l.rows.map((r) => (
              <li key={r.model} title={r.model} className="text-xs">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-ink">{r.short}</span>
                  <span className="shrink-0 text-muted tabular-nums">{r.calls.toLocaleString("en-US")}</span>
                </span>
                <span aria-hidden className="mt-0.5 block h-0.5 rounded-full bg-fill-3">
                  <span className="block h-full rounded-full bg-[#ff6600]" style={{ width: `${Math.max(1, Math.round(r.share * 100))}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Age({ age }: { age: ReturnType<typeof ageOf> }) {
  if (!age) return null;
  return (
    <span className="text-xs text-muted">
      {age.asOf}
      {age.old ? ` · ${age.old}` : ""}
    </span>
  );
}

function SectionHead({ id, title, at }: { id: string; title: string; at: unknown }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 id={id} className="text-lg font-semibold text-ink">
        {title}
      </h2>
      <Age age={ageOf(at)} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-2xl font-semibold text-ink tabular-nums">{value ?? "—"}</dd>
    </div>
  );
}

/** Today's model providers: calls and a dot, green answering, red failing, grey before the engine logs health; the
 *  Validator's judge (not in the chain) has no dot. */
function Providers({ list }: { list: Provider[] }) {
  if (!list.length) return null;
  return (
    <p className="relative mt-3 flex gap-x-4 gap-y-1 overflow-x-auto border-t border-line pt-3 text-xs text-muted sm:flex-wrap sm:overflow-visible" data-provider-strip>
      <span className="shrink-0 text-ink">Model providers today:</span>
      {list.map((p) => (
        <span key={p.host} className="shrink-0 whitespace-nowrap tabular-nums" title={!p.dot ? "not in the chain: no health kept" : p.ok === null ? "no health logged yet" : p.ok ? "answering" : "failing"}>
          {p.dot ? <span aria-hidden className={`mr-1 inline-block h-2 w-2 rounded-full ${p.ok === null ? "bg-fill-3" : p.ok ? "bg-good" : "bg-bad"}`} /> : null}
          {p.label}: {p.calls}
          {p.dot && p.ok === false ? <span className="ml-1 font-semibold text-bad">failing</span> : null}
          {p.dot && p.ok !== false ? <span className="sr-only">{p.ok === null ? " (no health yet)" : " (answering)"}</span> : null}
        </span>
      ))}
    </p>
  );
}

/** **bold** and `code` inside a line, as the reports write them; everything else is plain text. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={i} className="font-semibold text-ink">
            {part.slice(2, -2)}
          </strong>
        ) : part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          <code key={i} className="rounded bg-fill-3 px-1 font-mono text-[0.92em]">
            {part.slice(1, -1)}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}

function Report({ blocks }: { blocks: Block[] }) {
  return (
    <div className="mt-1">
      {blocks.map((b, i) =>
        b.kind === "table" ? (
          <div key={i} className="my-2 overflow-x-auto">
            <SortableTable className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs text-muted">
                  {b.head.map((c, k) => (
                    <th key={k} className="py-1 pr-3 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {b.rows.map((r, k) => (
                  <tr key={k}>
                    {r.map((c, j) => (
                      <td key={j} className="py-1 pr-3 align-top">
                        <Inline text={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
        ) : b.kind === "h1" ? (
          <h3 key={i} className="mt-2 text-base font-semibold text-ink">
            {b.text}
          </h3>
        ) : b.kind === "h2" ? (
          <h4 key={i} className="mt-3 text-sm font-semibold text-ink">
            {b.text}
          </h4>
        ) : b.kind === "li" ? (
          <p key={i} className="ml-3 text-xs break-words text-muted">
            • <Inline text={b.text} />
          </p>
        ) : (
          <p key={i} className="text-sm break-words text-muted">
            <Inline text={b.text} />
          </p>
        ),
      )}
    </div>
  );
}
