import { PlaceholderRows } from "../../placeholder-rows";
import { SettingsPage } from "../../settings-ui";

export default function Loading() {
  return (
    <SettingsPage title="Key providers" subtitle="Every key: availability, usage and limits">
      <PlaceholderRows rows={8} label="Loading Key providers" />
    </SettingsPage>
  );
}
