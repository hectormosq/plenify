import type { NextConfig } from "next";

const apiUrl = () => process.env.API_URL ?? "http://localhost:3200";

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  async redirects() {
    return [
      {
        source: "/",
        destination: "/dashboard",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiUrl()}/:path*`,
      },
    ];
  },
};

export default nextConfig;
