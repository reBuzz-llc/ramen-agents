// How The CEO is measured, four weeks, newest last. (1) The family's checks: the share of every
// member's actions the rules accepted, accepted / (accepted + refused), fences, held, failed and closed sites apart as the
// page counts them; the CEO's own beside it. (2) Proposals to you: what the CEO filed that reached the Decisions box and
// how you answered. Pure, so the tests read it. Counts are the data's own; a share is rounded down.

type Day = { day: string; allowed: number; refused: number };

export type WeekSpan = { from: string; to: string };

const localDay = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The four weeks ending today, oldest first: [today-27 .. today-21], ..., [today-6 .. today]. */
export function fourWeeks(now: number): WeekSpan[] {
  const d = new Date(now);
  const at = (back: number) => localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12).getTime());
  return [3, 2, 1, 0].map((i) => ({ from: at(7 * i + 6), to: at(7 * i) }));
}

export type CheckWeek = WeekSpan & { allowed: number; refused: number; share: number | null };

/** Accepted share in whole percent, rounded down (72.9 reads 72); null with no accepted or refused action. */
export const acceptedShare = (allowed: number, refused: number) => (allowed + refused ? Math.floor((allowed * 100) / (allowed + refused)) : null);

/** The weeks' accepted and refused actions over the members given (each member's day history), oldest first. */
export function checkWeeks(members: { history: Day[] }[], now: number): CheckWeek[] {
  return fourWeeks(now).map((w) => {
    let allowed = 0, refused = 0;
    for (const m of members)
      for (const d of m.history)
        if (d.day >= w.from && d.day <= w.to) {
          allowed += d.allowed;
          refused += d.refused;
        }
    return { ...w, allowed, refused, share: acceptedShare(allowed, refused) };
  });
}

/** The newest week against the one before: up (green), down, or the same; null when either has no share. */
export function arrow(weeks: { share: number | null }[]): { dir: "up" | "down" | "same"; points: number } | null {
  const [prev, cur] = [weeks.at(-2)?.share ?? null, weeks.at(-1)?.share ?? null];
  if (prev === null || cur === null) return null;
  return { dir: cur > prev ? "up" : cur < prev ? "down" : "same", points: Math.abs(cur - prev) };
}

// ---- proposals ---------------------------------------------------------------------------------------------------------

type Proposal = { ts: string; status: string; change?: { kind?: string } | null };
export type ProposalWeek = WeekSpan & { filed: number; approved: number; declined: number; waiting: number; expired: number };

export function askedTheOwner(p: Proposal): boolean {
  if (p.change?.kind === "roster") return true;
  return ["open", "approved", "declined", "expired", "refused"].includes(p.status);
}

/** Per week (by when it was filed), the proposals that reached the box and how they stand now. */
export function proposalWeeks(list: Proposal[], now: number): ProposalWeek[] {
  return fourWeeks(now).map((w) => {
    const out: ProposalWeek = { ...w, filed: 0, approved: 0, declined: 0, waiting: 0, expired: 0 };
    for (const p of list) {
      const day = p.ts.slice(0, 10);
      if (day < w.from || day > w.to || !askedTheOwner(p)) continue;
      out.filed++;
      if (p.status === "open") out.waiting++;
      else if (p.status === "declined") out.declined++;
      else if (p.status === "expired") out.expired++;
      else out.approved++; // approved, refused (approved, over the plan's limit), a roster one applied or failed
    }
    return out;
  });
}

/** The measure reads the board with a key, except a board on the dashboard itself (store "local": an install that has
 *  not moved to Peek), which needs none. */
export const boardKeyNeeded = (store: string): boolean => store !== "local";
