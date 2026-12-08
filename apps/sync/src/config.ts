import { z } from 'zod';

/**
 * Sync server configuration, read from environment variables once at startup.
 * Every variable is documented in the repo-root .env.example.
 */
/** An optional variable; empty counts as unset (a copied .env.example has `NAME=` lines). */
const optional = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === '' ? undefined : value.trim()));

const httpUrl = z.url({ protocol: /^https?$/ });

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
  /**
   * Messages a second each WebSocket may send on average, and in a burst (M7, D60). A socket over
   * its limit is closed; the client reconnects after a second and resyncs, losing nothing. Fast
   * typing sends about 30 a second (an update and a cursor move per key).
   */
  SYNC_MESSAGES_PER_SECOND: z.coerce.number().int().min(1).max(100_000).default(100),
  SYNC_MESSAGE_BURST: z.coerce.number().int().min(1).max(1_000_000).default(300),
  /**
   * `true` enables POST /dev/token and honours its grant tokens (D33, D48). Refused when
   * NODE_ENV=production.
   */
  DEV_AUTH: z.enum(['true', 'false']).default('false'),
  NODE_ENV: z.string().optional(),
  /** Comma-separated list of origins allowed to open WebSocket connections (used from M2). */
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:4173'),
  /**
   * This server's public HTTP origin (M4): the base of Google's redirect URI, and https here makes
   * the session cookie Secure. Must be same-site with APP_URL so the browser sends the cookie.
   */
  SYNC_PUBLIC_URL: httpUrl.default('http://localhost:1234'),
  /** The web app's origin (M4), for links in emails and redirects after Google sign-in. */
  APP_URL: httpUrl.default('http://localhost:5173'),
  /** How account emails go out (D48): `outbox` (kept in memory, GET /dev/outbox) or `resend`. */
  MAIL_TRANSPORT: z.enum(['outbox', 'resend']).default('outbox'),
  RESEND_API_KEY: optional,
  /** Sender for `resend`, e.g. `knitpad <no-reply@mail.example.com>` on a verified domain. */
  MAIL_FROM: optional,
  /** Google OAuth client (D29); both set turns "Continue with Google" on. */
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  /** `true` behind a proxy that appends the client's address to X-Forwarded-For (M8). */
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
});

export interface SyncConfig {
  host: string;
  port: number;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  storage: { kind: 'sqlite'; path: string } | { kind: 'postgres'; url: string };
  jwtSecret: string;
  /** Whether POST /dev/token is enabled and its grant tokens honoured (development only). */
  devAuth: boolean;
  allowedOrigins: string[];
  maxMessageBytes: number;
  /** The per-socket message rate limit (D60). */
  messageRate: { perSecond: number; burst: number };
  /** This server's public origin, without a trailing slash. */
  publicUrl: string;
  /** The web app's origin, without a trailing slash. */
  appUrl: string;
  mail: { transport: 'outbox' } | { transport: 'resend'; apiKey: string; from: string };
  google: { clientId: string; clientSecret: string } | null;
  trustProxy: boolean;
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
  const production = parsed.NODE_ENV === 'production';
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
    messageRate: { perSecond: parsed.SYNC_MESSAGES_PER_SECOND, burst: parsed.SYNC_MESSAGE_BURST },
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
    publicUrl: origin('SYNC_PUBLIC_URL', parsed.SYNC_PUBLIC_URL, production),
    appUrl: origin('APP_URL', parsed.APP_URL, production),
    mail: mailConfig(parsed, production),
    google: googleConfig(parsed.GOOGLE_CLIENT_ID, parsed.GOOGLE_CLIENT_SECRET),
    trustProxy: parsed.TRUST_PROXY === 'true',
  };
}

function invalid(message: string): ConfigError {
  return new ConfigError(`invalid sync server configuration: ${message}`);
}

/** An origin (scheme, host, port) from a URL variable; https only in production. */
function origin(name: string, url: string, production: boolean): string {
  const parsed = new URL(url);
  if (production && parsed.protocol !== 'https:')
    throw invalid(`${name} must be https in production`);
  return parsed.origin;
}

function mailConfig(parsed: z.infer<typeof EnvSchema>, production: boolean): SyncConfig['mail'] {
  if (parsed.MAIL_TRANSPORT === 'outbox') {
    // The outbox shows every email (and its link) to anyone who can reach /dev/outbox.
    if (production) throw invalid('MAIL_TRANSPORT=outbox is not allowed when NODE_ENV=production');
    return { transport: 'outbox' };
  }
  if (parsed.RESEND_API_KEY === undefined || parsed.MAIL_FROM === undefined) {
    throw invalid('MAIL_TRANSPORT=resend needs RESEND_API_KEY and MAIL_FROM');
  }
  return { transport: 'resend', apiKey: parsed.RESEND_API_KEY, from: parsed.MAIL_FROM };
}

function googleConfig(
  clientId: string | undefined,
  clientSecret: string | undefined,
): SyncConfig['google'] {
  if (clientId === undefined && clientSecret === undefined) return null;
  if (clientId === undefined || clientSecret === undefined) {
    throw invalid('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set, or neither');
  }
  return { clientId, clientSecret };
}

function requireDatabaseUrl(url: string | undefined): string {
  if (url === undefined) throw invalid('DATABASE_URL is required when SYNC_STORAGE=postgres');
  return url;
}

function devAuthAllowed(devAuth: boolean, nodeEnv: string | undefined): boolean {
  if (devAuth && nodeEnv === 'production') {
    throw invalid('DEV_AUTH=true is not allowed when NODE_ENV=production');
  }
  return devAuth;
}
