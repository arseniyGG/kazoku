import type { NextConfig } from "next";

const backendOrigin = (process.env.API_PROXY_TARGET ?? "http://localhost:8000")
  .replace(/\/$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendOrigin}/api/:path*`,
      },
      {
        source: "/static/:path*",
        destination: `${backendOrigin}/static/:path*`,
      },
    ];
  },
};

export default nextConfig;
