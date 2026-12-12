import { describe, expect, it } from 'vitest';
import { createInventoryRecoveryHealthTracker } from '../src/workers/inventoryRecovery.js';
import { supportsReplicaSetTransactions } from '../src/orders/inventory.js';

describe('inventory recovery worker health', () => {
  it('requires a named replica set, sessions, and a transaction-capable wire version', () => {
    expect(supportsReplicaSetTransactions({ setName: 'gosh-test', logicalSessionTimeoutMinutes: 30, maxWireVersion: 17 })).toBe(true);
    expect(supportsReplicaSetTransactions({ logicalSessionTimeoutMinutes: 30, maxWireVersion: 17 })).toBe(false);
    expect(supportsReplicaSetTransactions({ setName: 'old-set', logicalSessionTimeoutMinutes: 30, maxWireVersion: 6 })).toBe(false);
  });

  it('remains unhealthy until a successful run and becomes unhealthy when that success goes stale', () => {
    let now = 1_000;
    const health = createInventoryRecoveryHealthTracker(90_000, () => now);
    expect(health.getHealth().healthy).toBe(false);
    health.markStarted();
    health.markRunStarted();
    expect(health.getHealth().running).toBe(true);
    health.markSucceeded({ examined: 0, released: 0, awaitingProvider: 0 });
    expect(health.getHealth().healthy).toBe(true);
    now += 90_001;
    expect(health.getHealth().healthy).toBe(false);
  });

  it('keeps a transaction-topology failure visible and blocked', () => {
    const health = createInventoryRecoveryHealthTracker();
    health.markStarted();
    health.markRunStarted();
    health.markFailed(true);
    expect(health.getHealth()).toMatchObject({ healthy: false, blocked: true, lastFailure: 'transaction_unavailable' });
  });

  it('marks a transient worker failure unhealthy until a later successful recovery', () => {
    const health = createInventoryRecoveryHealthTracker();
    health.markStarted();
    health.markRunStarted();
    health.markFailed(false);
    expect(health.getHealth()).toMatchObject({ healthy: false, blocked: false, lastFailure: 'recovery_failed' });
    health.markRunStarted();
    health.markSucceeded({ examined: 2, released: 1, awaitingProvider: 0 });
    expect(health.getHealth()).toMatchObject({ healthy: true, lastFailure: null, lastResult: { examined: 2, released: 1, awaitingProvider: 0 } });
  });
});
