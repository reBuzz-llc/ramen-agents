import { listPackages, listSetAside } from "@/lib/assets";
import { db } from "@/lib/db";
import { pageMe } from "@/lib/page-me";
import { can } from "@/lib/roles";
import PackagesView from "./packages-view";

export const metadata = { title: "Packages · Productive Peek" };

/** The packages, on their own page and in the top bar; they were the Asset page's second list. */
export default async function PackagesPage() {
  const who = await pageMe("/packages");
  const d = await db();
  const canEdit = can(who.role, "assets.edit");
  // the set-aside ones are for the people who edit: a member sees the offers only
  const [packages, setAsideRows] = await Promise.all([listPackages(d, who.tenantId), canEdit ? listSetAside(d, who.tenantId) : Promise.resolve([])]);
  return <PackagesView packages={packages} setAside={setAsideRows} canEdit={canEdit} isOwner={who.role === "owner"} />;
}
