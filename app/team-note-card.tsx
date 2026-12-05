import { agentName } from "@/lib/agent-names";
import { clockIn } from "@/lib/periods";
import type { TeamNote } from "@/lib/team-note";
import { panel } from "@/lib/ui-classes";

/** The day's team note (lib/team-note.ts), as written: plain text, no link, nothing to press. */
export default function TeamNoteCard({ note, tz }: { note: TeamNote; tz?: string | null }) {
  return (
    <section aria-label="Today's note" data-team-note={note.day} className={`mt-6 ${panel} px-4 py-3 text-sm`}>
      <p className="text-xs text-muted">
        Today&apos;s note from {agentName("The CEO")}, {clockIn(note.at, tz)}
      </p>
      <p className="mt-1 break-words whitespace-pre-line">{note.text}</p>
    </section>
  );
}
