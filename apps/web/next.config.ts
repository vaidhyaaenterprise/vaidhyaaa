import type { NextConfig } from 'next';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  outputFileTracingRoot: join(appDir, '../..'),
  reactStrictMode: true,
  // Serve static images directly while the Next.js security update is pending.
  images: { unoptimized: true },
  transpilePackages: ['@vaidya/shared'],
  serverExternalPackages: ['@vaidya/logging'],
};

export default nextConfig;
