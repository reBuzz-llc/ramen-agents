import { currentIdentity } from "@/lib/identity";
import WorkPlanView from "../work-plan-view";
import OffBox from "../off-box";

export const metadata = { title: "Work plan · Bot Dashboard" };

export default async function WorkPlanPage() {
  return <WorkPlanView identity={await currentIdentity()} tab="plan" extra={<OffBox />} />;
}
