import type { Identity } from "@/lib/identity";
import PageShell from "./page-shell";
import { PlaceholderRows } from "./placeholder-rows";

export { PlaceholderRows };

/** `head`: the classes of the page's own title block, so the title stands where the page will put it. */
export default function PagePlaceholder({ identity, title, subtitle, rows, head = "pt-2 pb-3" }: { identity: Identity; title: string; subtitle?: string; rows?: number; head?: string }) {
  return (
    <PageShell identity={identity} title={title}>
      <div className={head}>
        <h1 className="text-3xl font-bold text-ink">{title}</h1>
        {subtitle ? <p className="mt-0.5 text-sm text-muted">{subtitle}</p> : null}
      </div>
      <PlaceholderRows rows={rows} label={`Loading ${title}`} />
    </PageShell>
  );
}
