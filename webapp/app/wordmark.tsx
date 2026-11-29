export default function Wordmark({ className = "" }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load on purpose (see above)
    <a
      href="/"
      aria-label="ramen-agents, home"
      className={`glass pressable flex h-11 shrink-0 items-center rounded-full px-4 font-rounded text-base font-bold tracking-tight text-ink ${className}`}
    >
      ramen<span style={{ color: "#ff6600" }}>-</span>agents
    </a>
  );
}
