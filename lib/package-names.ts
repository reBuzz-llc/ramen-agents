// The names a lead's Package cell has carried, mapped to the four packages kept when the list was merged (17 rows
// folded into 4; the bigger offers moved off Packages). The fleet writes the kept names from then on; this map lets
// counts over older leads land on the package they belong to. A name not here is counted under its own name, as not kept.
// Shown to the bots in GET /v1/stats/packages ("names"), so they read the same map. Pure.
export const KEPT_NAMES = ["Starter Website", "Monthly Website Care", "AI Agent Setup", "Website Upgrade"] as const;

const MAP: Record<string, (typeof KEPT_NAMES)[number]> = {
  "starter website": "Starter Website",
  "smb website care retainer": "Monthly Website Care",
  "new york small business website care retainer": "Monthly Website Care",
  "website & app care retainer": "Monthly Website Care",
  "professional website maintenance for new york small businesses": "Monthly Website Care",
  "professional website maintenance for ny small businesses": "Monthly Website Care",
  "monthly website care": "Monthly Website Care",
  "ai agent for your nyc business: 24/7 support & sales": "AI Agent Setup",
  "ai agent solutions for smbs": "AI Agent Setup",
  "24/7 ai customer support agents for nyc small businesses": "AI Agent Setup",
  "ai appointment scheduling system for nyc smbs": "AI Agent Setup",
  "boost your nyc business with ai-powered appointment scheduling": "AI Agent Setup",
  "ai agent setup": "AI Agent Setup",
  "website upgrade": "Website Upgrade",
};

/** The kept package a Package cell's name counts under, or null (a bigger offer, or a name nobody mapped). */
export function keptName(raw: string | null | undefined): (typeof KEPT_NAMES)[number] | null {
  const k = (raw ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!k) return null;
  if (MAP[k]) return MAP[k];
  // the long AI support and website upgrade names carried their prices, which changed: matched by their start
  if (k.startsWith("boost your nyc business with 24/7 ai customer support")) return "AI Agent Setup";
  if (k.startsWith("upgrade your website for")) return "Website Upgrade";
  return null;
}

export const NAME_MAP: Record<string, string> = { ...MAP };
