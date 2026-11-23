import { pino, type Logger } from 'pino';
import type { SyncConfig } from './config.ts';

export type { Logger };

/**
 * Structured JSON logs to stdout. Never log document contents, tokens or
 * share-link secrets; log document names and ids only.
 */
export function createLogger(config: Pick<SyncConfig, 'logLevel'>): Logger {
  return pino({
    name: 'knitpad-sync',
    level: config.logLevel,
    redact: {
      paths: ['token', '*.token', 'req.headers.authorization', 'req.headers.cookie'],
      censor: '[redacted]',
    },
  });
}
