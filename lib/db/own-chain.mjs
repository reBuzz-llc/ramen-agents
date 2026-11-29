// The second migration chain: the company's own features (drizzle-own/, lib/db/schema-own.ts), run after ./drizzle in
// their own migrations table. A copy of Peek without them has no drizzle-own folder, and every runner skips it.
import path from "node:path";

export const OWN_FOLDER = "drizzle-own";
export const OWN_TABLE = "__drizzle_migrations_own";
export const OWN_JOURNAL = path.join(OWN_FOLDER, "meta", "_journal.json");
