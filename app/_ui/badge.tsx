// Badge: a small coloured pill label (the words are always shown too).
import type { HTMLAttributes, ReactNode } from "react";

export const BADGE_TONE = {
  good: "bg-good/15 text-good",
  bad: "bg-bad/15 text-bad",
  go: "bg-accent-tint text-accent-ink",
  wait: "bg-line text-ink",
  none: "",
} as const;

type Props = {
  tone?: keyof typeof BADGE_TONE;
  children: ReactNode;
  className?: string;
} & HTMLAttributes<HTMLSpanElement>;

export function Badge({ tone = "none", children, className = "", ...rest }: Props) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs whitespace-nowrap ${BADGE_TONE[tone]} ${className}`.trim()} {...rest}>
      {children}
    </span>
  );
}
