// PageHeader: a page's title (<h1>) with its one-line lead (<p>) under it. Renders the two elements side by side
// (no wrapper), so it drops into the page's own container.
import type { ReactNode } from "react";
import { pageLead, pageTitle } from "@/lib/ui-classes";

type Props = {
  title: ReactNode;
  lead?: ReactNode;
  id?: string;
  tabIndex?: number;
  className?: string;
};

export function PageHeader({ title, lead, id, tabIndex, className = "" }: Props) {
  return (
    <>
      <h1 id={id} tabIndex={tabIndex} className={`${pageTitle} ${className}`.trim()}>{title}</h1>
      {lead != null ? <p className={pageLead}>{lead}</p> : null}
    </>
  );
}
