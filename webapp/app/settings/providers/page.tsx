import { BOTS_DIR } from "@/lib/bots";
import { readTick } from "@/lib/tick-read";
import TickLine from "../../tick-line";
import { SettingsPage } from "../../settings-ui";
import KeyTabs from "./key-tabs";
import { PROVIDERS_SUBTITLE } from "@/lib/ext-keys";

export const metadata = { title: "Key providers · Settings" };

export default async function ProvidersPage() {
  const tick = await readTick(BOTS_DIR);
  return (
    <SettingsPage title="Key providers" subtitle={PROVIDERS_SUBTITLE}>
      <TickLine tick={tick} className="mb-4" />
      <KeyTabs />
    </SettingsPage>
  );
}
