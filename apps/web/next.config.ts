import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The /api proxy cuts request bodies at 10 MB by default. Vault uploads go up to 1.5 GB (Ryan, 2026-11-30).
  experimental: { middlewareClientMaxBodySize: "1600mb" },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_PROXY_TARGET ?? "http://127.0.0.1:4001"}/api/:path*` }];
  },
};

export default nextConfig;
