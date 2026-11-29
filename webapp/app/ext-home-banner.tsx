// The starter's version of app/ext-home-banner.tsx: until the first-run questions are answered (lib/family.ts), a line
// above the world says what the agents do not know yet and links to /setup.
import Link from "next/link";
import { familyMissing, readFamily } from "@/lib/family";

export async function HomeBanner() {
  const missing = familyMissing(await readFamily());
  if (!missing.length) return null;
  return (
    <p className="mx-auto mb-3 max-w-3xl rounded-lg border border-line bg-panel px-4 py-2 text-sm text-ink">
      The agents do not know who you are yet ({missing.join(", ")}).{" "}
      <Link href="/setup" className="font-semibold text-accent hover:underline">
        Answer a few questions
      </Link>
    </p>
  );
}
