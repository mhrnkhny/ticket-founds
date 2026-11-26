import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { db } from './db';
import { env } from './env';

function createAuth() {
  const e = env();
  return betterAuth({
    appName: 'Ticket Monitor',
    baseURL: e.NEXT_PUBLIC_APP_URL,
    secret: e.AUTH_SECRET,
    trustedOrigins: [e.NEXT_PUBLIC_APP_URL],
    database: prismaAdapter(db(), { provider: 'postgresql' }),
    emailAndPassword: {
      enabled: true,
      // Single administrator: accounts are created only through the guarded /setup bootstrap.
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    // Stored in Postgres so limits hold across serverless instances.
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: { '/sign-in/email': { window: 300, max: 5 } },
    },
    advanced: {
      useSecureCookies: e.NEXT_PUBLIC_APP_URL.startsWith('https://'),
      ipAddress: { ipAddressHeaders: ['x-forwarded-for', 'x-real-ip'] },
    },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const g = globalThis as unknown as { __tmAuth?: Auth };

export function auth(): Auth {
  g.__tmAuth ??= createAuth();
  return g.__tmAuth;
}
