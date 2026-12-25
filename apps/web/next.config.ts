import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: 'standalone',
  // Knowledge base files (up to 10 MB) pass through a server action on their way to the API.
  experimental: { serverActions: { bodySizeLimit: '11mb' } },
};

export default nextConfig;
