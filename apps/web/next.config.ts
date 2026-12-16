import path from "node:path";
import type { NextConfig } from "next";

const api = process.env.API_URL ?? "http://127.0.0.1:8100";

const config: NextConfig = {
  reactStrictMode: true,
  // gzip buffers server-sent events. Vercel compresses at the edge instead.
  compress: false,
  devIndicators: false,
  turbopack: { root: path.join(__dirname, "..", "..") },
  // Lets a phone on the same Wi-Fi open the dev server.
  allowedDevOrigins: ["127.0.0.1", "192.168.*.*", "10.*.*.*"],
  // The browser only ever talks to this origin, so session cookies stay first-party.
  rewrites: async () => [{ source: "/api/:path*", destination: `${api}/api/:path*` }],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
      ],
    },
  ],
};

export default config;
