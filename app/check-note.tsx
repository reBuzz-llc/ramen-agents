import { checkLine } from "@/lib/draft-checks-words";

/** The quality checks a draft fails, before it is sent; nothing when it fails none. */
export default function CheckNote({ words }: { words: readonly string[] | undefined }) {
  return words?.length ? (
    <p data-check-note className="mt-2 rounded-lg border border-accent bg-accent-tint px-3 py-2 text-sm font-medium text-accent-ink">
      {checkLine(words)}
    </p>
  ) : null;
}
