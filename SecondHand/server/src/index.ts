import { app } from './app.js';
import { env } from './config/env.js';
import { connectDatabase } from './db/connect.js';
import { startInventoryRecoveryWorker } from './workers/inventoryRecovery.js';

try {
  await connectDatabase(env.MONGODB_URI);
  startInventoryRecoveryWorker();
  app.listen(env.PORT, () => { console.log(`Marketplace API listening on port ${env.PORT}`); });
} catch (error) {
  const candidate = error as { code?: unknown; name?: unknown; cause?: { code?: unknown; name?: unknown } };
  const source = candidate.cause && typeof candidate.cause === 'object' ? candidate.cause : candidate;
  const errorCode = typeof source.code === 'number' && Number.isFinite(source.code)
    ? source.code
    : typeof source.code === 'string' && /^[a-z0-9_]{1,64}$/i.test(source.code)
      ? source.code
      : undefined;
  console.error(JSON.stringify({
    event: 'api_startup_failed',
    stage: 'database_connection',
    errorType: typeof candidate.name === 'string' ? candidate.name : 'UnknownError',
    errorCode,
    causeType: typeof source.name === 'string' ? source.name : undefined,
  }));
  process.exitCode = 1;
}
