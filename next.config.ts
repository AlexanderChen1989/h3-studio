import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  devIndicators: false,
  // H3V_DEBUG=1 (pnpm dev:debug): the browser's console.log / warn / error also print in the dev terminal.
  logging: { browserToTerminal: process.env.H3V_DEBUG === "1" ? true : "warn" },
};

export default nextConfig;
