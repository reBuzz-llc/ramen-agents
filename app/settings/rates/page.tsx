import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { displayName } from "@/lib/display-name";
import { pageMe } from "@/lib/page-me";
import { can } from "@/lib/roles";
import { DEFAULT_WEIGHTS, EXTRAS, OUTCOMES } from "@/lib/leaderboard";
import { goalsOf, MAX_WEEKLY_GOAL, weeklyGoalsOf } from "@/lib/send-goals";
import { settingsTitle } from "@/lib/settings-nav";
import { btnOutline, btnPrimary, control, fieldLabel, helper, sectionTitle } from "@/lib/ui-classes";
import { PendingForm } from "../../ui";
import SectionHead from "../section-head";

export const metadata = { title: settingsTitle("rates") };

const label = (k: string) => k[0].toUpperCase() + k.slice(1);
const POINT_LABEL: Record<string, string> = { sent: "Sent (email or WhatsApp)", replies: "Reply", meetings: "Meeting", clients: "Client", followUps: "Follow-up sent", fixed: "Agent draft fixed", goalDays: "Day the send limit was reached", bounced: "Taken off per bounce", didPer: "Things done on Peek per point" };

export default async function Rates(props: PageProps<"/settings/rates">) {
  const who = await pageMe("/settings/rates");
  const msg = (await props.searchParams).msg;
  const s = who.settings;
  const owner = can(who.role, "settings.rates");
  const goals = goalsOf(s);
  const weekly = weeklyGoalsOf(s);
  // each person's own goals: everyone on the team but an owner account (no owner is measured against a goal)
  const team = (await (await db()).select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(and(eq(users.tenantId, who.tenantId), eq(users.active, true))).orderBy(asc(users.name))).filter((u) => u.role !== "owner");
  const own = s.sendGoals?.people ?? {};
  return (
    <>
      <SectionHead slug="rates" msg={msg} />

      <section aria-labelledby="defaults">
        <h2 id="defaults" className={sectionTitle}>
          Default rates for new members
        </h2>
        <p className={helper}>
          A new member starts on these, and anyone without a rate of their own uses them; each person&apos;s own rate is set
          under People. A statement is hours × the hourly rate + the outcome bonus × (replies + meetings + clients). Nothing
          is computed until both are set; the hourly base must meet the minimum wage or contract terms where the person works.
        </p>
        <PendingForm action="/api/settings" method="post" className="mt-4 grid gap-4 sm:grid-cols-3">
          <input type="hidden" name="action" value="rates" />
          <label className={fieldLabel}>
            Hourly
            <input name="hourly" type="number" step="0.01" min={0} inputMode="decimal" defaultValue={s.rates?.hourly ?? ""} placeholder="Owner sets" disabled={!owner} className={control} />
          </label>
          <label className={fieldLabel}>
            Outcome bonus
            <input name="outcomeBonus" type="number" step="0.01" min={0} inputMode="decimal" defaultValue={s.rates?.outcomeBonus ?? ""} placeholder="Owner sets" disabled={!owner} className={control} />
          </label>
          <label className={fieldLabel}>
            Currency
            <input name="currency" defaultValue={s.rates?.currency ?? "USD"} maxLength={3} disabled={!owner} className={`${control} uppercase`} />
          </label>
          {owner ? (
            <div className="sm:col-span-3">
              <button className={btnPrimary}>Save rates</button>
            </div>
          ) : (
            <p className={`${helper} sm:col-span-3`}>The owner sets these.</p>
          )}
        </PendingForm>
      </section>

      <section aria-labelledby="person-goals">
        <h2 id="person-goals" className={sectionTitle}>
          Send limits
        </h2>
        <p className={helper}>
          The most emails and WhatsApp messages each person may send, follow-ups included. At the limit their pack shows no more
          drafts and Mark sent is refused until the next day (or week). An empty box is the default shown in it; a new mailbox or
          number starts low. The day starts at midnight in the company&apos;s time zone (Company).
        </p>
        {team.length ? (
          <PendingForm action="/api/settings" method="post" className="mt-4">
            <input type="hidden" name="action" value="personGoals" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2" data-person-goals>
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2 font-normal">Person</th>
                    <th className="py-2 font-normal">Emails a day</th>
                    <th className="py-2 font-normal">WhatsApp a day</th>
                    <th className="py-2 font-normal">Emails a week</th>
                    <th className="py-2 font-normal">WhatsApp a week</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {team.map((u) => {
                    const name = displayName(u.name, u.email);
                    const box = (field: "email" | "whatsapp" | "weeklyEmail" | "weeklyWhatsapp", max: number, placeholder: string, label: string) => (
                      <td>
                        <input name={`${field}:${u.id}`} type="number" min={0} max={max} inputMode="numeric" defaultValue={own[u.id]?.[field] ?? ""} placeholder={placeholder} aria-label={`${label} for ${name}`} disabled={!owner} className={control} />
                      </td>
                    );
                    return (
                      <tr key={u.id}>
                        <td className="font-medium">{name}</td>
                        {box("email", 200, String(goals.email), "Emails a day")}
                        {box("whatsapp", 200, String(goals.whatsapp), "WhatsApp messages a day")}
                        {box("weeklyEmail", MAX_WEEKLY_GOAL, weekly.email === null ? "no limit" : String(weekly.email), "Emails a week")}
                        {box("weeklyWhatsapp", MAX_WEEKLY_GOAL, weekly.whatsapp === null ? "no limit" : String(weekly.whatsapp), "WhatsApp messages a week")}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {owner ? (
              <button className={`mt-3 ${btnOutline}`}>Save send limits</button>
            ) : (
              <p className={`${helper} mt-2`}>The owner changes these.</p>
            )}
          </PendingForm>
        ) : (
          <p className={`${helper} mt-2`}>Nobody on the team yet.</p>
        )}
      </section>

      <section aria-labelledby="points">
        <h2 id="points" className={sectionTitle}>
          Leaderboard points
        </h2>
        <p className={helper}>Points on the leaderboard; empty means the default shown. &ldquo;Things done on Peek per point&rdquo;: one point for every this many (0 turns it off). Hours never earn points.</p>
        <PendingForm action="/api/settings" method="post" className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <input type="hidden" name="action" value="points" />
          {[...OUTCOMES, ...EXTRAS].map((k) => (
            <label key={k} className={fieldLabel}>
              {POINT_LABEL[k] ?? label(k)}
              <input name={k} type="number" min={0} inputMode="numeric" defaultValue={s.points?.[k] ?? ""} placeholder={String(DEFAULT_WEIGHTS[k])} disabled={!owner} className={control} />
            </label>
          ))}
          {owner ? (
            <div className="col-span-2 sm:col-span-4">
              <button className={btnOutline}>Save points</button>
            </div>
          ) : null}
        </PendingForm>
      </section>
    </>
  );
}
