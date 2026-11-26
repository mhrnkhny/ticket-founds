import { type WebEnv, parseEnv, webEnvSchema } from '@tm/config';

let cached: WebEnv | undefined;

/** Validated server environment. Throws a readable error listing every missing/invalid variable. */
export function env(): WebEnv {
  cached ??= parseEnv(webEnvSchema, process.env);
  return cached;
}
