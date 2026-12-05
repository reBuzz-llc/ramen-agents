import { Badge, BADGE_TONE } from "@/app/_ui/badge";
import { tone } from "@/lib/lead-workflow";

/** A status's colour group as chip classes (the words are always shown too). */
export const CHIP: Record<ReturnType<typeof tone>, string> = BADGE_TONE;

export function Chip({ status }: { status: string | null }) {
  if (!status) return null;
  return <Badge tone={tone(status)}>{status}</Badge>;
}
