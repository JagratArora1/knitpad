import { createBenchAccount } from './accounts/bench-account.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/open-database.ts';

/**
 * Creates a bench account for the production smoke run (D64) and prints `{ email, password }` as
 * JSON, and nothing else. Run it on the server, which has the database settings:
 *
 *   fly ssh console -a knitpad-sync -C "node apps/sync/src/bench-account.ts"
 *
 * `--name=<name>` sets the name others see (default "Bench"), e.g. for the demo video.
 * The smoke run signs in with it and deletes it at the end through the app (D63).
 */
const nameArgument = process.argv.slice(2).find((arg) => arg.startsWith('--name='));
const config = loadConfig(process.env);
const db = await openDatabase(config.storage);
try {
  const account = await createBenchAccount(
    db,
    nameArgument === undefined ? {} : { name: nameArgument.slice('--name='.length) },
  );
  process.stdout.write(`${JSON.stringify(account)}\n`);
} finally {
  await db.close();
}
