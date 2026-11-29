// Runs once when the Next.js server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Watch the bots for things worth a notification (lib/alerts.ts).
    const { startAlertWatcher } = await import("./lib/alerts");
    startAlertWatcher();
    // Keep a daily usage history for Settings > Key providers > Reports (lib/usage-history.ts).
    const { startUsageRecorder } = await import("./lib/usage-history");
    startUsageRecorder();
    const { startWarm } = await import("./lib/warm-copies");
    startWarm();
  }
}
