import { loadConfig } from './config.ts';
import { openDatabase } from './db/open-database.ts';
import { createLogger } from './logger.ts';
import { createSyncServer } from './server.ts';
import { openDocumentStore } from './store/open-store.ts';

const config = loadConfig(process.env);
const logger = createLogger(config);
const store = await openDocumentStore(config.storage);
const db = await openDatabase(config.storage);
const sync = createSyncServer(config, logger, { store, db });

const { port } = await sync.start();
logger.info(
  {
    host: config.host,
    port,
    storage: config.storage.kind,
    devAuth: config.devAuth,
    mail: config.mail.transport,
    google: config.google !== null,
  },
  'sync server listening',
);

let stopping = false;
function shutdown(signal: NodeJS.Signals): void {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  sync.stop().then(
    () => process.exit(0),
    (error: unknown) => {
      logger.error({ err: error }, 'shutdown failed');
      process.exit(1);
    },
  );
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
