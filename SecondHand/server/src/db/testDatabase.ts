import mongoose from 'mongoose';

export const ATLAS_TEST_DATABASE_NAME = 'gosh_marketplace_test';

export class TestDatabaseConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestDatabaseConfigurationError';
  }
}

function getDatabaseName(uri: string): string | null {
  try {
    const parsed = new URL(uri);
    return decodeURIComponent(parsed.pathname.replace(/^\/+/, '').split('/')[0] || '');
  } catch {
    return null;
  }
}

export function validateTestDatabaseUri(testUri: string | undefined, productionUri: string | undefined): string {
  if (!testUri?.trim()) {
    throw new TestDatabaseConfigurationError(
      'MONGODB_TEST_URI is missing. Configure it with an Atlas URI for gosh_marketplace_test; MONGODB_URI is never used as a test fallback.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(testUri);
  } catch {
    throw new TestDatabaseConfigurationError('MONGODB_TEST_URI is invalid. Configure a mongodb+srv:// Atlas test URI.');
  }

  if (parsed.protocol !== 'mongodb+srv:') {
    throw new TestDatabaseConfigurationError('MONGODB_TEST_URI must use mongodb+srv:// for Atlas transaction testing.');
  }

  if (productionUri?.trim() && testUri.trim() === productionUri.trim()) {
    throw new TestDatabaseConfigurationError('MONGODB_TEST_URI must not equal MONGODB_URI.');
  }

  if (getDatabaseName(testUri) !== ATLAS_TEST_DATABASE_NAME) {
    throw new TestDatabaseConfigurationError('MONGODB_TEST_URI must point exactly to the gosh_marketplace_test database.');
  }

  return testUri;
}

export async function connectAtlasTestDatabase(testUri: string | undefined, productionUri: string | undefined): Promise<void> {
  const validatedUri = validateTestDatabaseUri(testUri, productionUri);
  await mongoose.connect(validatedUri, { serverSelectionTimeoutMS: 10000 });

  if (!mongoose.connection.db) throw new TestDatabaseConfigurationError('Atlas test database did not expose a database handle.');
  if (mongoose.connection.name !== ATLAS_TEST_DATABASE_NAME) {
    await mongoose.disconnect();
    throw new TestDatabaseConfigurationError('Connected database is not gosh_marketplace_test.');
  }

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!validateTransactionHello(hello)) {
    await mongoose.disconnect();
    throw new TestDatabaseConfigurationError('Connected Atlas deployment does not advertise replica-set transaction support.');
  }

  await verifyAtlasTransactionCommitAndRollback();
}

export function validateTransactionHello(hello: { setName?: unknown; logicalSessionTimeoutMinutes?: unknown; maxWireVersion?: unknown }): boolean {
  return typeof hello.setName === 'string'
    && hello.setName.length > 0
    && typeof hello.logicalSessionTimeoutMinutes === 'number'
    && hello.logicalSessionTimeoutMinutes > 0
    && typeof hello.maxWireVersion === 'number'
    && hello.maxWireVersion >= 7;
}

export async function verifyAtlasTransactionCommitAndRollback(): Promise<void> {
  if (mongoose.connection.name !== ATLAS_TEST_DATABASE_NAME) {
    throw new TestDatabaseConfigurationError('Transaction verification must run only in gosh_marketplace_test.');
  }

  const collection = mongoose.connection.db!.collection('_gosh_transaction_verification');
  await collection.deleteMany({});

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await collection.insertOne({ kind: 'committed', nonce: new mongoose.Types.ObjectId() }, { session });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });

    const committed = await collection.findOne({ kind: 'committed' });
    if (!committed) throw new TestDatabaseConfigurationError('Atlas transaction commit verification failed.');

    await session.withTransaction(async () => {
      await collection.insertOne({ kind: 'rolled_back', nonce: new mongoose.Types.ObjectId() }, { session });
      throw new Error('intentional rollback');
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'intentional rollback') {
      throw new TestDatabaseConfigurationError('Atlas transaction commit or rollback verification failed.');
    }
  } finally {
    await session.endSession();
  }

  if (await collection.findOne({ kind: 'rolled_back' })) {
    await collection.deleteMany({});
    throw new TestDatabaseConfigurationError('Atlas transaction rollback verification left data behind.');
  }
  await collection.deleteMany({});
}
