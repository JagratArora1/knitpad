import { z } from 'zod';

/**
 * Sync server configuration, read from environment variables once at startup.
 * Every variable is documented in the repo-root .env.example.
 */
const EnvSchema = z.object({
  SYNC_HOST: z.string().min(1).default('127.0.0.1'),
  SYNC_PORT: z.coerce.number().int().min(0).max(65_535).default(1234),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Path of the SQLite file that stores Yjs document state (used from M2). */
  SQLITE_PATH: z.string().min(1).default('./data/knitpad.sqlite'),
  /**
   * HMAC secret for the JWTs clients present on connect (used from M2).
   * Optional in M0 so the stub can start without secrets; M2 makes it required.
   */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters').optional(),
  /** Comma-separated list of origins allowed to open WebSocket connections (used from M2). */
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:4173'),
});

export interface SyncConfig {
  host: string;
  port: number;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  sqlitePath: string;
  jwtSecret: string | undefined;
  allowedOrigins: string[];
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** Parses and validates configuration. Throws ConfigError listing every invalid variable. */
export function loadConfig(env: Record<string, string | undefined>): SyncConfig {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new ConfigError(`invalid sync server configuration: ${details}`);
  }
  const parsed = result.data;
  return {
    host: parsed.SYNC_HOST,
    port: parsed.SYNC_PORT,
    logLevel: parsed.LOG_LEVEL,
    sqlitePath: parsed.SQLITE_PATH,
    jwtSecret: parsed.JWT_SECRET,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  };
}
