import { redirect } from "next/navigation";
import { leaderboardHref } from "@/lib/leaderboard-link";

/** The Leaderboard and This week are one page, at /week: an old address opens it at the same period, with that person's points open. */
export default async function OldLeaderboard(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(leaderboardHref(await props.searchParams));
}
