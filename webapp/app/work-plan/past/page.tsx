import { currentIdentity } from "@/lib/identity";
import WorkPlanView from "../../work-plan-view";

export const metadata = { title: "Past jobs · Work plan · Bot Dashboard" };

export default async function WorkPlanPastPage() {
  return <WorkPlanView identity={await currentIdentity()} tab="past" />;
}
