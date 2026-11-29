export function PlaceholderRows({ rows = 6, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div data-placeholder role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-11 animate-pulse rounded-xl bg-line/60 motion-reduce:animate-none" style={{ opacity: 1 - i * 0.1 }} />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}
