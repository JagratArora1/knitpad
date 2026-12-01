import { z } from 'zod';

/**
 * Sync server configuration, read from environment variables once at startup.
 * Every variable is documented in the repo-root .env.example.
 */
const EnvSchema = z.object({
  SYNC_HOST: z.string().min(1).default('127.0.0.1'),
  SYNC_PORT: z.coerce.number().int().min(0).max(65_535).default(1234),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /**
   * Where documents are stored (D30): `sqlite` (development and tests) or `postgres` (production,
   * Neon). Explicit, so a DATABASE_URL in a developer's .env is never used by accident.
   */
  SYNC_STORAGE: z.enum(['sqlite', 'postgres']).default('sqlite'),
  /** Path of the SQLite file that stores Yjs document state. */
  SQLITE_PATH: z.string().min(1).default('./data/knitpad.sqlite'),
  /** Postgres connection URL, required when SYNC_STORAGE=postgres. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  /** HMAC secret for the connect tokens clients present (D32). Required: no anonymous sync, ever. */
  JWT_SECRET: z
    .string({ error: 'JWT_SECRET is required' })
    .min(32, 'JWT_SECRET must be at least 32 characters'),
  /**
   * Largest WebSocket message accepted, in bytes (D34). Applies before authentication, so one huge
   * message can't tie up the server. Default 4 MiB, room for a long note's first sync.
   */
  SYNC_MAX_MESSAGE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(64 * 1024 * 1024)
    .default(4 * 1024 * 1024),
  /** `true` enables POST /dev/token (D33). Refused when NODE_ENV=production. */
  DEV_AUTH: z.enum(['true', 'false']).default('false'),
  NODE_ENV: z.string().optional(),
  /** Comma-separated list of origins allowed to open WebSocket connections (used from M2). */
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:4173'),
});

export interface SyncConfig {
  host: string;
  port: number;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  storage: { kind: 'sqlite'; path: string } | { kind: 'postgres'; url: string };
  jwtSecret: string;
  /** Whether POST /dev/token is enabled (development only). */
  devAuth: boolean;
  allowedOrigins: string[];
  maxMessageBytes: number;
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
    storage:
      parsed.SYNC_STORAGE === 'postgres'
        ? { kind: 'postgres', url: requireDatabaseUrl(parsed.DATABASE_URL) }
        : { kind: 'sqlite', path: parsed.SQLITE_PATH },
    jwtSecret: parsed.JWT_SECRET,
    devAuth: devAuthAllowed(parsed.DEV_AUTH === 'true', parsed.NODE_ENV),
    maxMessageBytes: parsed.SYNC_MAX_MESSAGE_BYTES,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  };
}

function requireDatabaseUrl(url: string | undefined): string {
  if (url === undefined) {
    throw new ConfigError(
      'invalid sync server configuration: DATABASE_URL is required when SYNC_STORAGE=postgres',
    );
  }
  return url;
}

function devAuthAllowed(devAuth: boolean, nodeEnv: string | undefined): boolean {
  if (devAuth && nodeEnv === 'production') {
    throw new ConfigError(
      'invalid sync server configuration: DEV_AUTH=true is not allowed when NODE_ENV=production',
    );
  }
  return devAuth;
}
