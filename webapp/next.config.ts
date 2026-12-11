import type { NextConfig } from "next";
import { REMOVED_ROUTES } from "./lib/removed-routes";

const nextConfig: NextConfig = {
  // Lets `npm run dev` be opened through tailscale serve too; production (`npm start`) needs no entry.
  allowedDevOrigins: ["*.ts.net", "**.ts.net"],
  // scripts/deploy.sh builds into a staging folder while the live dashboard keeps serving .next, so a build in
  // progress -- or one that fails -- never takes the dashboard down.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Next 16.5 would add an upgrade block to the tracked AGENTS.md on every dev run; this keeps it out of the file.
  experimental: { agentUpgrade: false },
  async redirects() {
    return REMOVED_ROUTES.map((source) => ({ source, destination: "/", permanent: false }));
  },
};

export default nextConfig;
