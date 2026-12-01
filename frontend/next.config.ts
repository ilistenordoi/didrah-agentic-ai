import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  outputFileTracingExcludes: { '/local-fonts/*': ['./app/fonts/**'] },
};

export default nextConfig;
