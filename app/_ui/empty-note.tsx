// EmptyNote: the "nothing here yet" panel, a muted small paragraph on the panel background.
import type { HTMLAttributes, ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
  pad?: "p-3" | "p-4" | "p-5" | "p-6" | "px-3 py-2";
  round?: "rounded-lg" | "rounded-xl" | "rounded-2xl";
  border?: boolean;
} & HTMLAttributes<HTMLParagraphElement>;

export function EmptyNote({ children, className = "", pad = "p-4", round = "rounded-xl", border = false, ...rest }: Props) {
  return (
    <p className={`${round} ${border ? "border border-line " : ""}bg-panel ${pad} text-sm text-muted ${className}`.trim()} {...rest}>
      {children}
    </p>
  );
}
