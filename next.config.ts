import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the Arena live-preview origin to load dev resources when running `next dev`.
  allowedDevOrigins: ["sbx-ocn3vdtieoetjfzt.arena.site"],
};

export default nextConfig;
