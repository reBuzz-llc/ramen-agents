import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { pageMe } from "@/lib/page-me";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { can } from "@/lib/roles";
import { displayName } from "@/lib/display-name";
import { readTakenFilters } from "@/lib/taken-filters";
import { summaryOf, takenView } from "@/lib/taken-view";
import { getViewPrefs } from "@/lib/view-prefs-db";
import { periodOf } from "@/lib/periods";
import TakenView from "./taken-view";

export const metadata = { title: "Taken leads · Productive Peek" };

/** One person's taken leads: the leads they hold and the ones they sent this week on the left, the chosen
 *  lead's changes on the right, every person's change named. Yourself, or anyone for the owner and managers,
 *  as on This week. A lead opens in its side panel on this page (?lead=<id>), and the list has filters. */
export default async function TakenPage(props: PageProps<"/week/taken/[userId]">) {
  const who = await pageMe();
  const [{ userId }, sp] = await Promise.all([props.params, props.searchParams]);
  if (userId !== who.userId && !can(who.role, "week.team")) notFound();
  const d = await db();
  const people = await d.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(eq(users.tenantId, who.tenantId));
  const person = people.find((p) => p.id === userId);
  if (!person) notFound();
  // the sends listed are the Leaderboard's period's (p, from, to, at in the address; this week without them)
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined));
  const q = { p: one("p"), from: one("from"), to: one("to"), at: one("at") };
  const now = new Date();
  const asked = periodOf(q, now, who.settings);
  const period = asked.problem ? periodOf({}, now, who.settings) : asked;
  const span = period.key === "range" || period.key === "week" && !period.current ? `${period.fromDay} to ${period.toDay}` : period.label.toLowerCase();
  const kept = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));
  const back = `/week${kept.size ? `?${kept}` : ""}`;
  const [items, view] = await Promise.all([
    takenView(d, who.tenantId, person, people, period.from, now, period.until),
    getViewPrefs(d, who.tenantId, who.userId).catch(() => null),
  ]);
  const name = displayName(person.name, person.email);
  const lead = Array.isArray(sp.lead) ? sp.lead[0] : sp.lead;
  const openId = items.some((i) => i.id === lead) ? lead! : null;
  return <TakenView items={items} summary={summaryOf(items)} title={userId === who.userId ? "Your taken leads" : `Taken by ${name}`} holder={name} openId={openId} filters={readTakenFilters(sp)} span={span} back={back} />;
}
