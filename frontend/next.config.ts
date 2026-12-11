import { join } from "node:path";

import type { NextConfig } from "next";

const repoRoot = join(process.cwd(), "..");

const nextConfig: NextConfig = {
  // The off-chain library is a sibling package (file:../off-chain): let the
  // bundler and file tracing see the whole repository.
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  // Cardano libraries use Node features; load them natively on the server.
  serverExternalPackages: ["praetor-off-chain", "@meshsdk/core", "@meshsdk/core-cst", "@contracts-library/meshjs"],
};

export default nextConfig;
