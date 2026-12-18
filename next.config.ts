import type { NextConfig } from 'next';

/**
 * Static export for GitHub Pages: `npm run build` writes plain files to out/.
 * There is no server; accounts and data live in Firebase (see src/lib/backend).
 */
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
