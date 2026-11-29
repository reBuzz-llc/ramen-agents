import { PART_LABEL, sideText, type CeoChange } from "@/lib/ceo-changes";
import CeoChangeUndo from "./ceo-change-undo";

export default function CeoChangeRow({ c, name, undoable }: { c: CeoChange; name: string; undoable: boolean }) {
  return (
    <li className="flex items-start justify-between gap-3" data-ceo-change={c.id}>
      <p className="min-w-0 break-words text-ink">
        <span className="mr-2 text-xs text-muted tabular-nums">{c.applied_at.replace("T", " ").slice(5, 16)}</span>
        <span className="font-semibold">{name}</span>
        {" · "}
        {c.part === "persona" ? `persona · ${c.section}` : c.part ? PART_LABEL[c.part] : c.field || c.kind}
        {" · "}
        <span className="text-muted">{sideText(c, "before")}</span>
        {" → "}
        {sideText(c, "after")}
        {c.reason ? <span className="text-xs text-muted"> · {c.reason}</span> : null}
        {c.status === "undone" ? <span className="ml-1 text-xs font-semibold text-muted">· Undone{c.undone_by ? ` by ${c.undone_by}` : ""}</span> : null}
        {c.status === "reverted" ? <span className="ml-1 text-xs font-semibold text-bad">· Reverted by the Validator{c.validator_note ? `: ${c.validator_note}` : ""}</span> : null}
      </p>
      {undoable ? <CeoChangeUndo id={c.id} /> : null}
    </li>
  );
}
