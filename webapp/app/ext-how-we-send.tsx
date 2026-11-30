import type { LeadResults } from "@/lib/lead-results";

export function HowWeSend({ results }: { results: LeadResults }) {
  const team = results.sending.team ?? [];
  return (
    <section className="mb-5 rounded-xl bg-panel px-4 pt-3.5 pb-4">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">How we send{team.length ? ` (${team.join(", ")})` : ""}</h2>
        {results.ready ? (
          <span className="text-xs text-muted tabular-nums">
            <span className="font-semibold text-ink">{results.sending.sent}</span> marked Email Sent ·{" "}
            <span className="font-semibold text-ink">{results.sending.repliesWeek}</span> answers in the last 7 days
          </span>
        ) : null}
      </header>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-ink/90">
        <li>On the Leads board, filter to rows with a Draft email and an empty Status (WhatsApp statuses count as empty).</li>
        <li>Read the draft against the business&apos;s own site and fix anything wrong. A draft starting &quot;skip:&quot; needs nothing.</li>
        <li>Send it from your team&apos;s mailbox to the row&apos;s Business email, as written (the first line is the subject if it starts &quot;Subject:&quot;).</li>
        <li>Set Status to &quot;Email Sent&quot;.</li>
        <li>
          When they answer, set Result (Replied, Meeting, Client, Not interested, Bounced) and Result date. This is the only way the
          family learns what works.
        </li>
      </ol>
      <p className="mt-2 text-xs text-muted">
        The CEO&apos;s daily task names that day&apos;s drafted businesses with links; finishing it is what counts.
      </p>
    </section>
  );
}
