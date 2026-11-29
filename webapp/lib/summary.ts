// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localIso } from "./local-time.ts";
// Two small helpers for the bots' own databases: local time as the bots write it, and a quoted SQL string.
export { localIso };
export const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;
