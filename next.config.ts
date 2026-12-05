import type { NextConfig } from "next";
import { REMEMBER_SECONDS } from "./lib/page-memory";

const nextConfig: NextConfig = {
  // PGlite ships its own WebAssembly Postgres; keep it out of the server bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // A visited page opens at once for a short while; app/fresh-pages.tsx keeps it honest.
  experimental: { staleTimes: { dynamic: REMEMBER_SECONDS } },
  // Guide, Team and Privacy live under Settings: their old addresses answer 308 before any page runs, so a step anchor
  // (/guide#send) is kept by the browser
  async redirects() {
    return [
      { source: "/guide", destination: "/settings/guide", permanent: true },
      { source: "/family", destination: "/settings/team", permanent: true },
      { source: "/privacy", destination: "/settings/privacy", permanent: true },
    ];
  },
};

export default nextConfig;
