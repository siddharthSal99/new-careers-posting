import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    resolveAlias: {
      // See lib/blake3-stub.js: the LaTeX engine falls back to its own hash without it.
      "blake3-wasm/browser.js": "./lib/blake3-stub.js",
    },
  },
};

export default nextConfig;
