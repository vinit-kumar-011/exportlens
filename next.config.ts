import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the Arena live-preview origin to load dev resources when running `next dev`.
  allowedDevOrigins: ["sbx-ocn3vdtieoetjfzt.arena.site"],
  // Stage K: former top-level sections moved into workspaces. Old deep links
  // (bookmarks, emails, shared URLs) redirect permanently-in-spirit via 307 —
  // switch to permanent:true once the new URLs have bedded in. Matching
  // redirect pages also exist under each old path as a fallback.
  async redirects() {
    return [
      { source: "/discover", destination: "/buyers/discover", permanent: false },
      { source: "/leads", destination: "/buyers", permanent: false },
      { source: "/leads/:id", destination: "/buyers/:id", permanent: false },
      { source: "/verification", destination: "/buyers/verification", permanent: false },
      { source: "/classification", destination: "/buyers/classification", permanent: false },
      { source: "/campaigns", destination: "/outreach?tab=campaigns", permanent: false },
      { source: "/integrations", destination: "/settings?tab=integrations", permanent: false },
    ];
  },
};

export default nextConfig;
