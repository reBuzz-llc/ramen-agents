import type { ChannelCount, ReplyWeeks } from "@/lib/reply-weeks";
import { panel } from "@/lib/ui-classes";

const pct = (c: ChannelCount) => (c.rate === null ? "–" : `${Math.round(c.rate * 100)}%`);
const cell = (c: ChannelCount) => `${c.sent} sent · ${c.replied} replied · ${pct(c)}`;

/** The Leads page's weekly block: first messages sent, how many of them were answered, and the reply rate, per channel,
 *  for the last 7 days and the 7 before. */
export default function ReplyWeeksBlock({ w, className = "" }: { w: ReplyWeeks; className?: string }) {
  const rows = [
    ["Email", w.last_7_days.email, w.the_7_before.email],
    ["WhatsApp", w.last_7_days.whatsapp, w.the_7_before.whatsapp],
  ] as const;
  return (
    <section aria-labelledby="reply-weeks" data-reply-weeks className={`mt-3 ${panel} px-3 py-2 text-sm ${className}`}>
      <h2 id="reply-weeks" className="sr-only">
        Replies by week
      </h2>
      <table className="w-full text-left tabular-nums">
        <thead className="text-xs text-muted">
          <tr>
            <th scope="col" className="py-1 pr-3 font-normal">
              Replies
            </th>
            <th scope="col" className="py-1 pr-3 font-normal">
              Last 7 days
            </th>
            <th scope="col" className="py-1 font-normal">
              The 7 before
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, now, before]) => (
            <tr key={label} className="border-t border-line">
              <th scope="row" className="py-1 pr-3 font-semibold">
                {label}
              </th>
              <td className="py-1 pr-3">{cell(now)}</td>
              <td className="py-1 text-muted">{cell(before)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted">Of the first messages sent in each week, how many have an answer so far. Record an answer with its button on the lead or on the Clock.</p>
    </section>
  );
}
