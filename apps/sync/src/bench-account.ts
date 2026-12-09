import { createBenchAccount } from './accounts/bench-account.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/open-database.ts';

/**
 * Creates a bench account for the production smoke run (D64) and prints `{ email, password }` as
 * JSON, and nothing else. Run it on the server, which has the database settings:
 *
 *   fly ssh console -a knitpad-sync -C "node apps/sync/src/bench-account.ts"
 *
 * The smoke run signs in with it and deletes it at the end through the app (D63).
 */
const config = loadConfig(process.env);
const db = await openDatabase(config.storage);
try {
  process.stdout.write(`${JSON.stringify(await createBenchAccount(db))}\n`);
} finally {
  await db.close();
}
