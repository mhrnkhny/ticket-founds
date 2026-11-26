import path from 'node:path';
import type { NextConfig } from 'next';

// Local development shares the repo-root .env with the worker. Vercel/CI inject real env vars instead.
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../.env'));
} catch {
  /* no root .env */
}

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const config: NextConfig = {
  // Internal workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: [
    '@tm/config',
    '@tm/contracts',
    '@tm/database',
    '@tm/monitoring',
    '@tm/notifications',
    '@tm/providers',
  ],
  serverExternalPackages: ['pg', '@prisma/adapter-pg'],
  turbopack: { root: path.resolve(import.meta.dirname, '../..') },
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default config;
