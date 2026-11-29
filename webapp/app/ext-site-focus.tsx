// The starter's version of app/ext-site-focus.tsx: there are no site-focus questions in
// the starter, so the Decisions box shows no notice and no row for them.
import type { ReactNode } from "react";

export type SiteFocusView = { notice: ReactNode; item: (d: unknown) => ReactNode | null };

export async function siteFocusView(_open?: unknown[]): Promise<SiteFocusView> {
  return { notice: null, item: () => null };
}
