import type { NextConfig } from "next";

const LOCAL_API_URL = "http://localhost:3200";

const apiUrl = () =>
  (process.env.NODE_ENV === "production" ? process.env.NEXT_PUBLIC_VERCEL_URL : undefined) ??
  process.env.NEXT_PUBLIC_API_URL ??
  LOCAL_API_URL;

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
