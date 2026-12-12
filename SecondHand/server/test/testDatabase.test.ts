import { describe, expect, it } from 'vitest';
import {
  TestDatabaseConfigurationError,
  validateTestDatabaseUri,
  validateTransactionHello,
} from '../src/db/testDatabase.js';

describe('Atlas transaction test database safety', () => {
  it('rejects a missing test URI', () => {
    expect(() => validateTestDatabaseUri(undefined, 'mongodb://127.0.0.1:27017/gosh_marketplace')).toThrow(
      /MONGODB_TEST_URI is missing/,
    );
  });

  it('rejects a non-SRV URI', () => {
    expect(() => validateTestDatabaseUri(
      'mongodb://127.0.0.1:27017/gosh_marketplace_test',
      'mongodb://127.0.0.1:27017/gosh_marketplace',
    )).toThrow(TestDatabaseConfigurationError);
  });

  it('rejects the wrong database name', () => {
    expect(() => validateTestDatabaseUri(
      'mongodb+srv://example.invalid/gosh_marketplace',
      'mongodb+srv://example.invalid/gosh_other_production',
    )).toThrow(/gosh_marketplace_test/);
  });

  it('rejects an exact production URI reuse', () => {
    const productionUri = 'mongodb+srv://example.invalid/gosh_marketplace_test';
    expect(() => validateTestDatabaseUri(
      productionUri,
      productionUri,
    )).toThrow(/MONGODB_TEST_URI must not equal MONGODB_URI/);
  });

  it('rejects an unsupported standalone hello response', () => {
    expect(validateTransactionHello({ logicalSessionTimeoutMinutes: 30 })).toBe(false);
  });

  it('accepts the required replica-set hello fields', () => {
    expect(validateTransactionHello({ setName: 'atlas-test', logicalSessionTimeoutMinutes: 30, maxWireVersion: 17 })).toBe(true);
  });

  it('rejects replica sets that do not advertise MongoDB 4.0 transaction wire support', () => {
    expect(validateTransactionHello({ setName: 'old-replica-set', logicalSessionTimeoutMinutes: 30, maxWireVersion: 6 })).toBe(false);
  });
});
