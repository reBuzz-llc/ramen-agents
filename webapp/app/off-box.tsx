import path from "node:path";
import { listBots, BOTS_DIR } from "@/lib/bots";
import { readChanges, undoableNow, type CeoChange } from "@/lib/ceo-changes";
import { forgeBoard, readForge } from "@/lib/forge";
import { ownerDecisions, type Decision } from "@/lib/owner-decisions";
import { settleNotices } from "@/lib/ext-notices";
import CeoChangeRow from "./ceo-change-row";
import { DecisionSaid, UndoByRule } from "./decision-actions";
import { againOf, dayWord } from "@/lib/decision-again";
import { SiteHelpList } from "./ext-site-help-list";
import { EmptyNote } from "./ui";

/** What sits below the Work plan without asking anything: the site help notices where this install has them
 *  (app/ext-site-help-list.tsx), the templates applied by rule, every CEO change (the box keeps only the ones that can
 *  still be undone), and the Forge's wishes already decided (the box keeps the ones waiting for Build or No). */
export default async function OffBox() {
  await settleNotices().catch(() => []); // a notice that is no longer true closes itself
  const { open, decided } = await ownerDecisions().catch(() => ({ open: [] as Decision[], decided: [] as Decision[] }));
  const byRule = decided.filter((d) => d.byRule);
  const [changes, bots] = await Promise.all([readChanges().catch(() => [] as CeoChange[]), listBots().catch(() => [])]);
  const undoable = undoableNow(changes);
  const forge = forgeBoard(await readForge(path.join(BOTS_DIR, "common-data", "shared-state", "forge.jsonl")).catch(() => []));
  const decidedWishes = ([["Building", forge.building], ["Built", forge.built], ["No", forge.declined]] as const).flatMap(([label, list]) => list.map((w) => ({ label, w })));
  const name = (slug: string) => bots.find((b) => b.slug === slug)?.name ?? slug;
  const box = "mt-6 scroll-mt-24 rounded-xl border border-line bg-panel px-4 py-3";
  return (
    <div data-off-box>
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
      <section id="ceo-changes" className={box}>
        <h2 className="text-lg font-semibold text-ink">CEO changes ({changes.length})</h2>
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
      </section>
      <section id="forge-decided" className={box}>
        <h2 className="text-lg font-semibold text-ink">The Forge: decided wishes ({decidedWishes.length})</h2>
        <p className="text-xs text-muted">Building, built and declined in the last 30 days. Wishes waiting for Build or No stay in the Decisions box.</p>
        {decidedWishes.length ? (
          <ul className="mt-2 divide-y divide-line text-sm">
            {decidedWishes.map(({ label, w }) => (
              <li key={w.id} className="py-1.5 break-words" data-wish={w.id}>
                <span className={`mr-2 text-xs font-semibold ${label === "Built" ? "text-good" : "text-muted"}`}>
                  {label} {w.decidedAt.replace("T", " ").slice(5, 16)}
                </span>
                <span className="text-ink">
                  {name(w.for)}: {w.what}
                </span>
                {w.note ? <span className="text-muted"> · “{w.note}”</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote className="mt-2">No decided wish in the last 30 days.</EmptyNote>
        )}
      </section>
    </div>
  );
}
