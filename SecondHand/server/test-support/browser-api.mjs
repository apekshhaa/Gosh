import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

if (process.env.GOSH_BROWSER_TEST !== '1') throw new Error('Refusing to start browser API outside the explicit isolated test environment.');

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mongoTempParent = path.join(workspaceRoot, '.data');
await mkdir(mongoTempParent, { recursive: true });
const mongoTempDir = await mkdtemp(path.join(mongoTempParent, 'browser-mongo-'));
let replSet;
try {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ dbPath: mongoTempDir, storageEngine: 'wiredTiger' }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
} catch (error) {
  await rm(mongoTempDir, { recursive: true, force: true });
  throw error;
}
process.env.NODE_ENV = 'test';
process.env.PORT = '4173';
process.env.MONGODB_URI = replSet.getUri('gosh_browser_test');
process.env.JWT_SECRET = 'local-browser-test-only-secret-never-use-in-production';
process.env.CLIENT_ORIGIN = 'http://127.0.0.1:3173';
process.env.COOKIE_SECURE = 'false';
process.env.PAYMENT_PROVIDER = 'disabled';
process.env.CASHFREE_SANDBOX_ENABLED = 'false';
process.env.IMAGE_STORAGE_PROVIDER = 'local';

const [{ app }, { User }, { SellerProfile }, { Product }, { startInventoryRecoveryWorker }] = await Promise.all([
  import('../dist/app.js'),
  import('../dist/models/User.js'),
  import('../dist/models/SellerProfile.js'),
  import('../dist/models/Product.js'),
  import('../dist/workers/inventoryRecovery.js'),
]);

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
const passwordHash = await bcrypt.hash('BrowserTest!2026', 4);
const seller = await User.create({ name: 'Browser Fixture Seller', email: 'seller@browser.test', passwordHash, role: 'seller' });
await SellerProfile.create({
  user: seller.id, displayName: 'Browser Fixture Closet', legalName: 'Browser Fixture Seller',
  address: { line1: '1 Test Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
  status: 'approved', agreementVersion: 'test-v1', agreementAcceptedAt: new Date(),
});
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="100%" height="100%" fill="#ddd0bf"/><text x="50%" y="50%" text-anchor="middle" font-size="30">TEST FIXTURE</text></svg>');
const secondImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="100%" height="100%" fill="#c8d6cf"/><text x="50%" y="50%" text-anchor="middle" font-size="30">SECOND TEST FIXTURE</text></svg>');
await Product.create(Array.from({ length: 13 }, (_, index) => ({
  seller: seller.id,
  title: index === 12 ? 'Blue cotton shirt fixture' : `Browser test listing ${index + 1}`,
  description: 'Isolated browser test fixture. This listing is never used in production.',
  category: index % 2 ? 'womens' : 'mens', subcategory: index % 2 ? 'tops' : 'shirts',
  brand: index === 0 ? 'Fixture Brand' : 'Browser Fixture', size: index % 2 ? 'M' : 'L',
  condition: index % 3 ? 'excellent' : 'very_good', pricePaise: 100000 + index * 10000,
  imageUrls: index === 12 ? [] : index === 11 ? ['/api/v1/uploads/111111111111111111111111/11111111-1111-4111-8111-111111111111.jpg'] : index === 0 ? [image, secondImage] : [image], inventory: 1, status: 'approved',
})));

let closing = false;
async function shutdown(exitCode = 0) {
  if (closing) return;
  closing = true;
  server.closeAllConnections();
  const failsafe = setTimeout(() => process.exit(0), 10_000);
  failsafe.unref();
  await Promise.allSettled([mongoose.disconnect(), replSet.stop()]);
  await rm(mongoTempDir, { recursive: true, force: true });
  clearTimeout(failsafe);
  process.exit(exitCode);
}
const server = createServer((request, response) => {
  if (request.method === 'POST' && request.url === '/__test/shutdown' && request.headers.origin === process.env.CLIENT_ORIGIN) {
    response.writeHead(202).end();
    setTimeout(() => void shutdown(), 100).unref();
    return;
  }
  app(request, response);
});
server.listen(4173, '127.0.0.1');
startInventoryRecoveryWorker(60_000);
server.on('error', (error) => {
  const code = error?.code;
  console.error(JSON.stringify({ event: 'browser_test_api_listen_failed', errorCode: typeof code === 'string' ? code : 'unknown' }));
  void shutdown(1);
});
process.on('SIGINT', () => void shutdown().then(() => process.exit(0)));
process.on('SIGTERM', () => void shutdown().then(() => process.exit(0)));
