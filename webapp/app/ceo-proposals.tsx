import { listBots } from "@/lib/bots";
import { changeProblem, describe, historyWords, readBoard, weekDates, type Change, type Proposal } from "@/lib/ceo-proposals";
import CeoProposalActions from "./ceo-proposal-actions";
import { EmptyNote } from "./ui";

export default async function CeoProposals({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const [{ open, decided }, bots] = await Promise.all([readBoard().catch(() => ({ open: [], decided: [] })), listBots().catch(() => [])]);
  if (!open.length && !decided.length) return null;
  const name = (slug: string) => bots.find((b) => b.slug === slug)?.name ?? slug;
  const title = `CEO proposals (${open.length} open)`;
  const body = (
    <>
      {open.length ? (
        <ul className="mt-1 divide-y divide-line text-sm">
          {open.map((p) => (
            <li key={p.id} className="py-2">
              <Body p={p} bot={name(p.bot)} />
              {changeProblem(p.change) ? <p className="mt-1 text-xs text-[#b42318]">Approve is off: {changeProblem(p.change)}.</p> : null}
              <CeoProposalActions id={p.id} canApprove={p.change !== null && !changeProblem(p.change)} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyNote small>Nothing open.</EmptyNote>
      )}
      {decided.length ? (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer text-xs text-muted">Decided in the last 7 days ({decided.length})</summary>
          <ul className="mt-1 divide-y divide-line">
            {decided.map((p) => (
              <li key={p.id} className="py-1.5">
                <span className={`mr-2 text-xs font-semibold ${p.status === "approved" ? "text-good" : "text-muted"}`}>
                  {p.status === "approved" ? "Approved" : p.status === "expired" ? "Expired" : p.status === "refused" ? "Refused" : "Declined"} {p.decided_at.replace("T", " ").slice(5, 16)}
                </span>
                <span className="text-ink">
                  {name(p.bot)}: <ChangeText c={p.change} />
                </span>
                {p.owner_note ? <span className="text-muted"> · “{p.owner_note}”</span> : null}
                {p.expired_note ? <span className="text-muted"> · {p.expired_note}</span> : null}
                {p.refused_reason ? <span className="text-bad"> · {p.refused_reason}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
  return (
    <div className={className}>
      {compact ? (
        <details id="proposals" className="scroll-mt-24 rounded-lg border border-line bg-panel px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold text-ink">{title}</summary>
          {body}
        </details>
      ) : (
        <section className="rounded-lg border border-line bg-panel px-3 py-2">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {body}
        </section>
      )}
    </div>
  );
}

// exported for its test (tests/ceo-proposals.test.ts)
export function Body({ p, bot }: { p: Proposal; bot: string }) {
  return (
    <div className="space-y-0.5">
      {/* not a <p>: an objective's key results are an <ol>, and the browser closes a <p> before a list */}
      <div className="text-ink">
        <span className="font-semibold">{bot}</span>
        <span className="ml-2 text-xs text-muted tabular-nums">{p.ts.replace("T", " ").slice(5, 16)}</span>
        <br />
        <ChangeText c={p.change} />
      </div>
      {p.goal_history ? <p className="text-xs text-muted tabular-nums">{historyWords(p.goal_history)}</p> : null}
      {p.reason ? <p className="text-xs text-muted">Why: {p.reason}</p> : null}
      {p.metric || p.expected ? (
        <p className="text-xs text-muted">
          Measure: {p.metric || "–"}
          {p.expected ? ` · expected: ${p.expected}` : ""}
        </p>
      ) : null}
      <p className="text-xs text-muted">Validator: {p.validator_note || "not reviewed yet"}</p>
    </div>
  );
}

function ChangeText({ c }: { c: Change | null }) {
  if (c?.kind === "okr")
    return (
      <span data-okr className="block">
        <span className="block font-semibold">The CEO proposes this week&apos;s objective{c.week ? <span className="font-normal text-muted"> · {weekDates(c.week)}</span> : null}</span>
        <span className="mt-0.5 block break-words">{c.objective}</span>
        {c.key_results.length ? (
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 break-words">
            {c.key_results.map((k, i) => (
              <li key={i}>{k}</li>
            ))}
          </ol>
        ) : null}
      </span>
    );
  if (c?.kind === "daily_goal") return <BeforeAfter kind={c.kind} title="Daily number" before={c.before === null ? "" : String(c.before)} after={String(c.number)} />;
  if (c?.kind === "own_goal") return <BeforeAfter kind={c.kind} title="New goal for itself" before={c.before} after={c.text} />;
  if (c?.kind === "goal" && c.before !== undefined) return <BeforeAfter kind={c.kind} title="New goal" before={c.before} after={c.text} />;
  if (c?.kind !== "edit_rule") return <>{describe(c)}</>;
  return (
    <span data-edit-rule>
      Reword rule {c.rule_id}:
      <span className="block break-words pl-3 text-muted">Before: {c.before || "(the wording was not recorded)"}</span>
      <span className="block break-words pl-3">After: {c.text}</span>
    </span>
  );
}

/** Spans only: it stands inside the decided list's <span> too. */
function BeforeAfter({ kind, title, before, after }: { kind: string; title: string; before: string; after: string }) {
  return (
    <span data-before-after={kind} className="block">
      {title}:
      <span className="mt-0.5 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        <span className="block min-w-0 whitespace-pre-line break-words text-muted">
          <span className="block text-xs font-semibold">Before</span>
          {before || "(none)"}
        </span>
        <span className="block min-w-0 whitespace-pre-line break-words">
          <span className="block text-xs font-semibold">After</span>
          {after}
        </span>
      </span>
    </span>
  );
}
