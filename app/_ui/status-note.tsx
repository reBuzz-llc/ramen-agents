// StatusNote: the one-line result message under a form or action, a small paragraph announced once (role="status").
import type { HTMLAttributes, ReactNode } from "react";

const TONE = { muted: "text-muted", bad: "text-bad", good: "text-good" } as const;

type Props = {
  children: ReactNode;
  className?: string;
  tone?: keyof typeof TONE;
} & HTMLAttributes<HTMLParagraphElement>;

export function StatusNote({ children, className = "", tone, ...rest }: Props) {
  return (
    <p role="status" className={`text-sm ${tone ? `${TONE[tone]} ` : ""}${className}`.trim()} {...rest}>
      {children}
    </p>
  );
}
