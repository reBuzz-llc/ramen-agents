import type { WaitingOther } from "@/lib/cross-channel";
import { OpenLead } from "@/app/_ui/lead-panel/host";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The leads sent on one channel that nobody may try on this one yet, each with the date it becomes free. */
export default function WaitingOtherList({ rows, channel }: { rows: WaitingOther[]; channel: "email" | "whatsapp" }) {
  return rows.length ? (
    <details data-waiting-other className="mt-3 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-muted">
        {channel === "whatsapp" ? "Emailed, no answer yet" : "Sent on WhatsApp, no answer yet"}: free to try {channel === "whatsapp" ? "on WhatsApp" : "by email"} later ({rows.length}{rows.length === 10 ? " soonest" : ""})
      </summary>
      <ul className="mt-1 space-y-1">
        {rows.map((r) => (
          <li key={r.id}>
            <OpenLead id={r.id} className="hover:underline">
              {r.business}
            </OpenLead>{" "}
            <span className="text-muted">· free from {day(r.freeAt)}</span>
          </li>
        ))}
      </ul>
    </details>
  ) : null;
}
