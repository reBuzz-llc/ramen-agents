import { channelWord, ownerDecisions, type Decision, type TemplateInfo } from "@/lib/owner-decisions";
import { listBots } from "@/lib/bots";
import { readChanges, undoableNow, type CeoChange } from "@/lib/ceo-changes";
import { toAnswer as asksOf } from "@/lib/box-rows";
import { settleNotices } from "@/lib/ext-notices";
import { BOX_LINKS } from "@/lib/ext-nav";
import { siteFocusView } from "./ext-site-focus";
import CeoChangeRow from "./ceo-change-row";
import { ownerItems, type OwnerItem } from "@/lib/owner-items";
import path from "node:path";
import { BOTS_DIR } from "@/lib/bots";
import { age, forgeBoard, readForge, type Wish } from "@/lib/forge";
import ForgeActions from "./forge-actions";
import { readRoster, rosterWords, statusWord, type RosterProposal, type Sheet } from "@/lib/roster-proposals";
import DecisionActions, { DecisionSaid, TemplatePairs } from "./decision-actions";
import { questionShape, REJECTED, TEMPLATE_OUTCOMES, templateQuestion, type Outcome } from "@/lib/decision-outcomes";
import { againOf, changedLine } from "@/lib/decision-again";
import ThinkAgain from "./think-again";
import { personaChange, type PersonaChange } from "@/lib/persona-change";
import OwnerItemDone from "./owner-item-done";
import RosterProposalActions from "./roster-proposal-actions";

export default async function OwnerDecisions({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  await settleNotices().catch(() => []); // closes the notices no longer true (lib/ext-notices.ts)
  const { open, decided: all } = await ownerDecisions().catch(() => ({ open: [] as Decision[], decided: [] as Decision[] }));
  const decided = all.filter((d) => !d.byRule);
  const [items, changes, bots, roster] = await Promise.all([
    ownerItems().catch(() => [] as OwnerItem[]),
    readChanges().catch(() => [] as CeoChange[]),
    listBots().catch(() => []),
    readRoster().catch(() => ({ open: [] as RosterProposal[], decided: [] as RosterProposal[] })),
  ]);
  const forge = forgeBoard(await readForge(path.join(BOTS_DIR, "common-data", "shared-state", "forge.jsonl")));
  const forgeAny = forge.open.length + forge.later.length > 0;
  const undoable = undoableNow(changes);
  const undoList = changes.filter((c) => undoable.has(c.id));
  const toAnswer = asksOf(open);
  if (!toAnswer.length && !decided.length && !items.length && !undoList.length && !roster.open.length && !roster.decided.length && !forgeAny) return null;
  const personaInfo = new Map<string, PersonaChange>(await Promise.all(items.filter((it) => it.persona).map(async (it) => [it.id, await personaChange({ ts: it.ts, title: it.title, persona: it.persona! }).catch(() => null)] as [string, PersonaChange | null])).then((xs) => xs.filter((x): x is [string, PersonaChange] => !!x[1])));
  const siteFocus = await siteFocusView(open); // the site-focus items and their Peek links (app/ext-site-focus.tsx)
  const name = (slug: string) => bots.find((b) => b.slug === slug)?.name ?? slug;
  const title = `Decisions waiting for you (${toAnswer.length + roster.open.length + forge.open.length})${items.length ? ` · your to-do list below (${items.length})` : ""}`;
  const rosterCard = (p: RosterProposal) => (
    <li key={p.id} className="py-2">
      <p className="text-ink">
        <span className="font-semibold">{rosterWords(p, name(p.bot))}</span>
        <span className="ml-2 text-xs text-muted tabular-nums">{p.ts.replace("T", " ").slice(5, 16)}</span>
      </p>
      {p.sheet.line ? <p className="mt-0.5 text-sm text-ink">{p.sheet.line}</p> : null}
      <SheetTable sheet={p.sheet} member={p.create?.name || name(p.bot)} />
      {p.reason ? <p className="mt-1 text-xs text-muted break-words">Why: {p.reason}</p> : null}
      {p.goalServed ? <p className="text-xs text-muted break-words">Serves: {p.goalServed}</p> : null}
      {p.create ? (
        <div className="mt-1 text-xs text-muted">
          <p className="break-words">
            Role: {p.create.role || "–"}
            {p.create.template ? ` · template ${p.create.template}` : ""}
            {p.create.expectedCalls !== null ? ` · about ${p.create.expectedCalls} calls a day` : ""}
          </p>
          {p.create.rules.length ? <p className="break-words">Rules: {p.create.rules.join(" · ")}</p> : null}
        </div>
      ) : null}
      <RosterProposalActions id={p.id} action={p.action} member={p.create?.name || name(p.bot)} newName={p.newName} draft={p.create ? { name: p.create.name, goal: p.create.goal, persona: p.create.persona } : null} />
    </li>
  );
  const answerBlock = (d: Decision, again?: { answers: Outcome[] | null }) => {
    const re = again ? { again: true, was: d.choice } : {};
    if (d.template) return <TemplateDetail id={d.id} t={d.template} outcomes={again?.answers ?? TEMPLATE_OUTCOMES} {...re} />;
    const q = questionShape(d);
    if (q.shape === "billing") return <DecisionActions id={d.id} done={false} outcomes={again?.answers ?? q.answers} {...re} />;
    if (q.shape === "proposal")
      return (
        <div data-proposal>
          <p className="mt-1 break-words">
            I propose <span className="font-semibold">{q.option}</span>
            {q.why ? `, because ${q.why}` : "."}
          </p>
          {q.others.length ? <p className="mt-0.5 text-xs break-words text-muted">Other options: {q.others.join("; ")}. To pick one, say so in the note and press Reject.</p> : null}
          <DecisionActions id={d.id} done={false} outcomes={q.answers} {...re} />
        </div>
      );
    if (q.shape === "open")
      return (
        <div data-open-question>
          <p className="mt-1 text-xs break-words text-muted">Options: {q.options.join("; ")}</p>
          <DecisionActions id={d.id} done={false} noteOnly {...re} />
        </div>
      );
    return <DecisionActions id={d.id} done={d.done} />;
  };
  const body = (
    <DecisionSaid>
      {siteFocus.notice}
      {toAnswer.length ? (
        <ul className="mt-1 space-y-3 text-sm" aria-label="Needs your answer">
          {toAnswer.map((d) =>
            siteFocus.item(d) ?? (
            <li key={d.id} data-decision={d.id} className="scroll-mt-24 text-ink">
              <p>
                {d.since ? <span className="mr-2 text-xs text-muted tabular-nums">{d.since.slice(5, 10)}</span> : null}
                {d.text}
                {d.link ? (
                  <a href={d.link.href} className="ml-2 text-xs font-semibold text-accent underline-offset-2 hover:underline">
                    {d.link.label}
                  </a>
                ) : null}
              </p>
              {answerBlock(d)}
            </li>
            ),
          )}
        </ul>
      ) : (
        roster.open.length || forge.open.length ? null : <p className="mt-1 text-sm text-muted">Nothing waiting.</p>
      )}
      {roster.open.length || roster.decided.length ? (
        <div className="mt-3 border-t border-line pt-2" aria-label="Roster proposals">
          <p className="text-xs font-semibold text-muted">Roster proposals ({roster.open.length} open)</p>
          {roster.open.length ? <ul className="divide-y divide-line text-sm">{roster.open.map(rosterCard)}</ul> : null}
          {roster.decided.length ? (
            <details className="mt-1 text-sm">
              <summary className="cursor-pointer text-xs text-muted">Decided in the last 7 days ({roster.decided.length})</summary>
              <ul className="mt-1 divide-y divide-line">
                {roster.decided.map((p) => (
                  <li key={p.id} className="py-1.5 break-words">
                    <span className={`mr-2 text-xs font-semibold ${p.status === "applied" ? "text-good" : p.status === "failed" ? "text-bad" : "text-muted"}`}>
                      {statusWord(p)} {p.decidedAt.replace("T", " ").slice(5, 16)}
                    </span>
                    <span className="text-ink">{rosterWords(p, name(p.bot))}</span>
                    {p.ownerNote ? <span className="text-muted"> · “{p.ownerNote}”</span> : null}
                    {p.expiredNote ? <span className="text-muted"> · {p.expiredNote}</span> : null}
                    {p.applyResult ? <span className="text-xs text-muted"> · {p.applyResult}</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
      {forgeAny ? (
        <div className="mt-3 border-t border-line pt-2" aria-label="The Forge">
          <p className="text-xs font-semibold text-muted">
            The Forge: what the members wish for ({forge.open.length} open)
          </p>
          {forge.open.length ? (
            <ul className="divide-y divide-line text-sm">
              {forge.open.map((w: Wish) => (
                <li key={w.id} className="py-2">
                  <p className="break-words text-ink">
                    <span className="font-semibold">{name(w.bot)}</span>
                    {w.for !== w.bot ? <span className="text-muted"> for {name(w.for)}</span> : null}
                    {": "}
                    {w.what}
                    <span className="ml-2 text-xs text-muted tabular-nums">{age(w.ts)} ago</span>
                  </p>
                  {w.why ? <p className="mt-0.5 text-xs break-words text-muted">Why: {w.why}</p> : null}
                  {w.keyResult ? <p className="text-xs break-words text-muted">Serves: {w.keyResult}</p> : null}
                  {w.note ? <p className="text-xs break-words text-muted">Earlier: {w.note}</p> : null}
                  <ForgeActions id={w.id} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No wish waiting.</p>
          )}
          {forge.later.length ? (
            <details className="mt-1 text-sm">
              <summary className="cursor-pointer text-xs text-muted">Later ({forge.later.length})</summary>
              <ul className="mt-1 divide-y divide-line">
                {forge.later.map((w) => (
                  <li key={w.id} className="py-1.5 break-words">
                    <span className="mr-2 text-xs font-semibold text-muted">Later {w.decidedAt.replace("T", " ").slice(5, 16)}</span>
                    <span className="text-ink">
                      {name(w.for)}: {w.what}
                    </span>
                    {w.note ? <span className="text-muted"> · “{w.note}”</span> : null}
                    <ForgeActions id={w.id} />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
      {items.length ? (
        <ul className="mt-3 space-y-2 border-t border-line pt-2 text-sm" aria-label="Your open items">
          {items.map((it) => (
            <li key={it.id} className={it.persona ? "text-ink" : "flex items-start justify-between gap-3 text-ink"}>
              <div className="min-w-0">
                <p>{it.title}</p>
                {personaInfo.get(it.id) ? <PersonaDetail c={personaInfo.get(it.id)!} /> : it.how ? <p className="text-xs text-muted break-words">{it.how}</p> : null}
              </div>
              <OwnerItemDone id={it.id} revert={!!it.persona} />
            </li>
          ))}
        </ul>
      ) : null}
      {undoList.length ? (
        <div className="mt-3 border-t border-line pt-2" aria-label="CEO changes you can undo">
          <p className="text-xs font-semibold text-muted">CEO changes you can still undo ({undoList.length})</p>
          <ul className="mt-1 space-y-2 text-sm">
            {undoList.map((c) => (
              <CeoChangeRow key={c.id} c={c} name={name(c.bot)} undoable />
            ))}
          </ul>
        </div>
      ) : null}
      {decided.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-semibold text-accent">Show decided ({decided.length})</summary>
          <ul className="mt-1 space-y-1 text-xs text-muted">
            {decided.map((d) => {
              const again = againOf(d);
              const changed = changedLine(d.earlier);
              return (
                <li key={d.id} data-decided={d.id}>
                  <span className="mr-2 tabular-nums">{d.decided_at.slice(5, 10)}</span>
                  <span className="text-ink">{d.status === "done" ? "Done" : d.choice === REJECTED ? "Reject" : d.choice}</span>
                  {" · "}
                  {d.text}
                  {d.note ? <span className="italic"> · “{d.note}”</span> : null}
                  {changed ? <span className="font-semibold text-ink" data-changed> · {changed}</span> : null}
                  {again.kind === "off" ? <ThinkAgain off={again.why} /> : null}
                  {again.kind === "on" ? (
                    <ThinkAgain chose={again.chose} line={again.line} note={again.note}>
                      {answerBlock(d, { answers: again.answers })}
                    </ThinkAgain>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
      <p className="mt-2 flex flex-wrap justify-end gap-x-3 border-t border-line pt-1.5 text-right text-xs" data-off-box-links>
        <a href="/work-plan#ceo-changes" className="text-muted underline-offset-2 hover:text-accent hover:underline">
          All CEO changes ({changes.length})
        </a>
        <a href="/work-plan#forge-decided" className="text-muted underline-offset-2 hover:text-accent hover:underline">
          The Forge&apos;s decided wishes
        </a>
        {BOX_LINKS.map((l) => (
          <a key={l.href} href={l.href} className="text-muted underline-offset-2 hover:text-accent hover:underline">
            {l.label}
          </a>
        ))}
        <a href="/work-plan#by-rule" className="text-muted underline-offset-2 hover:text-accent hover:underline">
          Applied by rule ({all.filter((d) => d.byRule).length})
        </a>
        <a href="/settings/glossary" className="text-muted underline-offset-2 hover:text-accent hover:underline">
          Glossary
        </a>
      </p>
    </DecisionSaid>
  );
  return (
    <div className={className}>
      {compact ? (
        <details id="decisions" className="scroll-mt-24 rounded-lg border border-line bg-panel px-3 py-2">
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

const fmt = (n: number) => n.toLocaleString("en-US");

/** The engine's resource sheet as a small table: the member's use yesterday, the family's allowance share, after the
 *  change, the Mac's memory. A value the sheet does not have is a dash. */
function SheetTable({ sheet, member }: { sheet: Sheet; member: string }) {
  const use =
    sheet.tokensYesterday !== null
      ? `${fmt(sheet.tokensYesterday)} tokens${sheet.callsYesterday !== null ? ` · ${fmt(sheet.callsYesterday)} calls` : ""}${sheet.estimate ? " (estimate)" : ""}`
      : sheet.callsYesterday !== null
        ? `${fmt(sheet.callsYesterday)} calls${sheet.estimate ? " (estimate)" : ""}`
        : "–";
  const rows: [string, string][] = [
    [`${member}, yesterday`, use],
    ["The Team's free allowance, yesterday", sheet.familyPct !== null ? `${Math.round(sheet.familyPct)}%` : "–"],
    ["With this change", sheet.afterPct !== null ? `about ${Math.round(sheet.afterPct)}%` : "–"],
    ["Mac memory", sheet.freeGb !== null ? `${sheet.freeGb.toFixed(1)} GB free${sheet.swapGb !== null ? ` · swap ${sheet.swapGb.toFixed(1)} GB` : ""}` : "–"],
  ];
  return (
    // a four-line key/value sheet, not a list: nothing to sort (the one table left plain; tests/tables.test.ts)
    <table data-nosort className="mt-1 w-full max-w-md text-xs">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} className="border-t border-line first:border-t-0">
            <th scope="row" className="py-0.5 pr-3 text-left font-normal text-muted">
              {k}
            </th>
            <td className="py-0.5 text-right whitespace-nowrap text-ink tabular-nums">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PersonaDetail({ c }: { c: PersonaChange }) {
  return (
    <div data-persona-change className="mt-0.5 space-y-1 text-xs break-words">
      <p>
        <span className={`font-semibold ${c.suggest === "keep" ? "text-good" : "text-[#b42318]"}`}>Suggested: {c.suggest === "keep" ? "Keep" : "look first"}</span>
        <span className="text-muted"> · {c.why}</span>
      </p>
      {c.commit ? <p className="text-muted">Made by: {c.commit.subject}</p> : null}
      {c.removed.length || c.added.length ? (
        <div className="rounded-md bg-fill-3 px-2 py-1.5">
          {c.removed.map((l, i) => (
            <p key={`r${i}`} className="text-muted line-through decoration-1">
              <span className="sr-only">before: </span>− {l}
            </p>
          ))}
          {c.added.map((l, i) => (
            <p key={`a${i}`} className="text-ink">
              <span className="sr-only">now: </span>+ {l}
            </p>
          ))}
          {c.more ? <p className="text-muted">and {c.more} more changed line{c.more === 1 ? "" : "s"}</p> : null}
        </div>
      ) : null}
      <p className="text-muted">Keep: today&apos;s wording stays. Revert: the earlier wording comes back.</p>
    </div>
  );
}

/** "Nov 20" from an ISO time (the day the template's text was uplifted); the text as given when it is not a date. */
const upliftDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
};

function TemplateDetail({ id, t, outcomes, again = false, was = "" }: { id: string; t: TemplateInfo; outcomes: Outcome[]; again?: boolean; was?: string }) {
  const leads = t.count ? `the ${t.count.toLocaleString("en-US")} ${t.group} leads` : `the ${t.group} leads`;
  const who = t.by ? `${t.by}'s` : "the";
  return (
    <div data-template className="mt-1 text-xs">
      {t.rules.length ? (
        <div className="text-bad">
          <p className="font-semibold">
            Breaks {t.rules.length === 1 ? "one writing rule" : `${t.rules.length} writing rules`}; Approve applies it anyway:
          </p>
          <ul className="mt-0.5 list-disc pl-4">
            {t.rules.map((r) => (
              <li key={r.rule}>
                {r.rule}: {r.detail}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-muted">Passes the writing rules.</p>
      )}
      <p data-template-question className="mt-2 text-sm font-semibold text-ink">{templateQuestion(t)}</p>
      <TemplatePairs
        id={id}
        outcomes={outcomes}
        again={again}
        was={was}
        channel={channelWord(t.channel)}
        beforeLabel={`Before: the Writer's draft${t.lead ? ` for ${t.lead}` : ""}`}
        before={t.before}
        after={t.text}
        afterLabel={
          t.uplifted ? (
            <>
              After: {who} template, uplifted{t.uplifted.by ? ` by ${t.uplifted.by}` : ""} on {upliftDate(t.uplifted.at)}
              {t.by ? `; ${t.by}'s own words are in Peek's history` : ""}, for {leads} (&lt;business&gt; is each lead&apos;s name)
            </>
          ) : (
            <>
              After: {who} template, for {leads} (&lt;business&gt; is each lead&apos;s name)
            </>
          )
        }
      />
    </div>
  );
}
