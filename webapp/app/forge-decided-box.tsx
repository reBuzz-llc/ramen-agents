import path from "node:path";
import { listBots, BOTS_DIR } from "@/lib/bots";
import { forgeBoard, readForge } from "@/lib/forge";
import { EmptyNote } from "./ui";

export default async function ForgeDecidedBox() {
  const bots = await listBots().catch(() => []);
  const forge = forgeBoard(await readForge(path.join(BOTS_DIR, "common-data", "shared-state", "forge.jsonl")).catch(() => []));
  const decidedWishes = ([["Building", forge.building], ["Built", forge.built], ["No", forge.declined]] as const).flatMap(([label, list]) => list.map((w) => ({ label, w })));
  const name = (slug: string) => bots.find((b) => b.slug === slug)?.name ?? slug;
  const box = "mt-6 scroll-mt-24 rounded-xl border border-line bg-panel px-4 py-3";
  return (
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
  );
}
