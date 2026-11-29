import { readFile } from "node:fs/promises";
import path from "node:path";
import { BOTS_DIR } from "@/lib/bots";
import { daysSince, parseGlossary, splitOpen, STALE_DAYS } from "@/lib/glossary";
import { SettingsPage } from "../../settings-ui";
import GlossaryView from "./glossary-view";
import { LINES } from "@/lib/ext-team";

export const metadata = { title: "Glossary · Settings" };
export const dynamic = "force-dynamic";

export default async function GlossaryPage() {
  const g = await readFile(/*turbopackIgnore: true*/ path.join(BOTS_DIR, "common-data", "glossary.json"), "utf8")
    .then((t) => parseGlossary(JSON.parse(t)))
    .catch(() => parseGlossary(null));
  const { entries, open } = splitOpen(g.sections);
  const total = entries.reduce((n, s) => n + s.items.length, 0);
  const age = daysSince(g.updated);
  return (
    <SettingsPage title="Glossary" subtitle={`Every made-up name in the Team: ${total} entries${open.length ? `, ${open.length} open question${open.length === 1 ? "" : "s"}` : ""}${g.updated ? `, updated ${g.updated}` : ""}`}>
      {age !== null && age > STALE_DAYS ? (
        <p role="status" className="rounded-xl bg-sys-orange/12 px-4 py-2.5 text-sm text-ink">
          Last updated {g.updated}, {age} days ago: some entries may be out of date. {LINES.glossaryKeeper} (common-data/glossary.json).
        </p>
      ) : null}
      {g.sections.length ? <GlossaryView sections={entries} open={open} /> : <p className="text-sm text-muted">The glossary file is not there yet (common-data/glossary.json).</p>}
    </SettingsPage>
  );
}
