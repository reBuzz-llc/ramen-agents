import { currentIdentity } from "@/lib/identity";
import PagePlaceholder from "../../page-placeholder";

export default async function Loading() {
  return <PagePlaceholder identity={await currentIdentity()} title="Past jobs" />;
}
