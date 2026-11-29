import { currentIdentity } from "@/lib/identity";
import WorkPlanView from "../../work-plan-view";

export const metadata = { title: "Leads · Work plan · Bot Dashboard" };

export default async function WorkPlanLeadsPage() {
  return <WorkPlanView identity={await currentIdentity()} tab="leads" />;
}
