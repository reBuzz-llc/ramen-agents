// The Settings section: every page in the Settings frame (./settings-frame.tsx) for a signed-in person. Each page signs
// its reader in itself (pageMe), except Guide and Privacy, which a visitor may read from the sign-in page: they show alone.
import { me } from "@/lib/auth";
import SettingsFrame from "./settings-frame";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const who = await me().catch(() => null);
  return who?.acked ? <SettingsFrame role={who.role}>{children}</SettingsFrame> : <>{children}</>;
}
