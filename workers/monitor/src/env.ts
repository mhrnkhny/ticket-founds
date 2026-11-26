import path from 'node:path';

/** Loads the repo-root .env for local runs. CI and Vercel inject real environment variables instead. */
export function loadLocalEnv() {
  try {
    process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
  } catch {
    /* no .env file: rely on the process environment */
  }
}
