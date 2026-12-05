// RouteLoading: the loading screen of a route (loading.tsx): grey placeholder bars, then the loading orb with words saying what loads.
import PixelLoader from "@/app/pixel-loader";

/** One grey pulsing placeholder bar; `className` gives its size, shape and colour classes. */
export function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse ${className}`} />;
}

export function RouteLoading({ label }: { label: string }) {
  return (
    <div aria-busy="true" className="space-y-4">
      <Skeleton className="h-7 w-48 rounded-lg bg-panel" />
      <Skeleton className="h-4 w-80 max-w-full rounded bg-panel" />
      <Skeleton className="h-28 rounded-xl border border-line bg-panel" />
      <Skeleton className="h-28 rounded-xl border border-line bg-panel" />
      <PixelLoader label={label} />
    </div>
  );
}
