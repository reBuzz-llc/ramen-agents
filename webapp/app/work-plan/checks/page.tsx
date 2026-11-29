import { currentIdentity } from "@/lib/identity";
import WorkPlanView from "../../work-plan-view";

export const metadata = { title: "Checks · Work plan · Bot Dashboard" };

export default async function WorkPlanChecksPage() {
  return <WorkPlanView identity={await currentIdentity()} tab="checks" />;
}
