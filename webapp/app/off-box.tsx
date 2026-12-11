import { listBots } from "@/lib/bots";
import { readChanges, undoableNow, type CeoChange } from "@/lib/ceo-changes";
import { ownerDecisions, type Decision } from "@/lib/owner-decisions";
import { settleNotices } from "@/lib/ext-notices";
import CeoChangeRow from "./ceo-change-row";
import { DecisionSaid, UndoByRule } from "./decision-actions";
import { againOf, dayWord } from "@/lib/decision-again";
import { SiteHelpList } from "./ext-site-help-list";
import { EmptyNote } from "./ui";
import { AccordionGroup, AccordionSection } from "./accordion";

export default async function OffBox() {
  await settleNotices().catch(() => []); // a notice that is no longer true closes itself
  const { open, decided } = await ownerDecisions().catch(() => ({ open: [] as Decision[], decided: [] as Decision[] }));
  const byRule = decided.filter((d) => d.byRule);
  const [changes, bots] = await Promise.all([readChanges().catch(() => [] as CeoChange[]), listBots().catch(() => [])]);
  const undoable = undoableNow(changes);
  const name = (slug: string) => bots.find((b) => b.slug === slug)?.name ?? slug;
  const box = "mt-6 scroll-mt-24 rounded-xl border border-line bg-panel px-4 py-3";
  return (
    <div data-off-box>
      <AccordionGroup>
      <SiteHelpList open={open} box={box} />
      <section id="by-rule" className={box}>
        <h2 className="text-lg font-semibold text-ink">Applied by rule ({byRule.length})</h2>
        <p className="text-xs text-muted">Templates that passed every writing rule, applied without asking. Each can be undone for a week.</p>
        {byRule.length ? (
          <DecisionSaid>
            <ul className="mt-2 space-y-2 text-sm">
              {byRule.map((d) => {
                const again = againOf(d);
                return (
                  <li key={d.id} data-by-rule={d.id} className="text-ink">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 break-words">
                        <span className="mr-2 text-xs text-muted tabular-nums">{dayWord(d.decided_at)}</span>
                        {d.text}
                        {d.template?.group ? <span className="text-muted"> · {d.template.group}</span> : null}
                        <span className="block text-xs text-muted">{again.kind === "off" ? again.why : again.kind === "on" ? again.chose : ""}{again.kind === "on" && d.choice === "Approve" ? ` Undo until ${dayWord(d.undoUntil)}.` : ""}</span>
                      </p>
                      {again.kind === "on" ? <UndoByRule id={d.id} keep={d.choice === "Decline"} /> : null}
                    </div>
                    {again.kind === "on" ? (
                      <p className="mt-0.5 text-xs break-words text-muted" data-undo-line>
                        {again.line}
                        {d.choice === "Approve" ? ` What comes back: ${d.replaces.text ? `“${d.replaces.text}”` : "the Writer's neutral wording"}.` : ""}
                      </p>
                    ) : null}
                    {d.template?.text ? (
                      <details className="mt-0.5 text-xs text-muted">
                        <summary className="inline-flex min-h-7 cursor-pointer items-center font-semibold text-accent pointer-coarse:min-h-9">Show the template</summary>
                        <p className="break-words whitespace-pre-line">{d.template.text}</p>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </DecisionSaid>
        ) : (
          <EmptyNote className="mt-2">None applied by rule in the last 30 days.</EmptyNote>
        )}
      </section>
      <AccordionSection id="ceo-changes" title={`CEO changes (${changes.length})`} summary={`${changes.length} ${changes.length === 1 ? "change" : "changes"}, ${undoable.size} can still be undone`} box={box}>
        <p className="text-xs text-muted">What the CEO changed by itself. {undoable.size} can still be undone, here or in the home page&apos;s Decisions box.</p>
        {changes.length ? (
          <ul className="mt-2 space-y-2 text-sm">
            {changes.map((c) => (
              <CeoChangeRow key={c.id} c={c} name={name(c.bot)} undoable={undoable.has(c.id)} />
            ))}
          </ul>
        ) : (
          <EmptyNote className="mt-2">No change yet.</EmptyNote>
        )}
      </AccordionSection>
      </AccordionGroup>
    </div>
  );
}
