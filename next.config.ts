import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // One self-contained server in .next/standalone, for the Docker image (D-003).
  output: "standalone",
  // The pose and face models and the camera library's files. Each has its version in its
  // path, so a browser may keep them for good (about 28 MB, downloaded once).
  async headers() {
    return [
      {
        source: "/models/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
