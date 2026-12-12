import { InventoryTransactionUnavailable, recoverExpiredReservations } from '../orders/inventory.js';

const DEFAULT_INTERVAL_MS = 30_000;
const HEALTH_STALE_AFTER_MS = 90_000;

export type InventoryRecoveryResult = { examined: number; released: number; awaitingProvider: number };
export type InventoryRecoveryWorkerHealth = {
  started: boolean;
  running: boolean;
  blocked: boolean;
  healthy: boolean;
  lastStartedAt: string | null;
  lastSucceededAt: string | null;
  lastFailedAt: string | null;
  lastFailure: 'transaction_unavailable' | 'recovery_failed' | null;
  lastResult: InventoryRecoveryResult | null;
};

type Clock = () => number;
type Recovery = () => Promise<InventoryRecoveryResult>;

export function createInventoryRecoveryHealthTracker(staleAfterMs = HEALTH_STALE_AFTER_MS, now: Clock = Date.now) {
  let started = false;
  let running = false;
  let blocked = false;
  let lastStartedAt: number | null = null;
  let lastSucceededAt: number | null = null;
  let lastFailedAt: number | null = null;
  let lastFailure: InventoryRecoveryWorkerHealth['lastFailure'] = null;
  let lastResult: InventoryRecoveryResult | null = null;

  return {
    markStarted() { started = true; },
    markRunStarted() { running = true; lastStartedAt = now(); },
    markSucceeded(result: InventoryRecoveryResult) {
      running = false;
      lastSucceededAt = now();
      lastFailure = null;
      lastResult = result;
    },
    markFailed(transactionUnavailable: boolean) {
      running = false;
      lastFailedAt = now();
      lastFailure = transactionUnavailable ? 'transaction_unavailable' : 'recovery_failed';
      if (transactionUnavailable) blocked = true;
    },
    getHealth(at = now()): InventoryRecoveryWorkerHealth {
      const fresh = lastSucceededAt !== null
        && at - lastSucceededAt <= staleAfterMs
        && lastFailure === null;
      return {
        started,
        running,
        blocked,
        healthy: started && fresh && !blocked,
        lastStartedAt: lastStartedAt === null ? null : new Date(lastStartedAt).toISOString(),
        lastSucceededAt: lastSucceededAt === null ? null : new Date(lastSucceededAt).toISOString(),
        lastFailedAt: lastFailedAt === null ? null : new Date(lastFailedAt).toISOString(),
        lastFailure,
        lastResult: lastResult ? { ...lastResult } : null,
      };
    },
  };
}

const healthTracker = createInventoryRecoveryHealthTracker();
let timer: ReturnType<typeof setInterval> | null = null;

export function getInventoryRecoveryWorkerHealth(): InventoryRecoveryWorkerHealth {
  return healthTracker.getHealth();
}

export function startInventoryRecoveryWorker(intervalMs = DEFAULT_INTERVAL_MS): ReturnType<typeof setInterval> {
  if (timer) return timer;
  if (!Number.isInteger(intervalMs) || intervalMs < 1000) throw new RangeError('Inventory recovery interval must be at least one second');
  healthTracker.markStarted();

  const run = async (recover: Recovery = recoverExpiredReservations) => {
    const before = healthTracker.getHealth();
    if (before.running || before.blocked) return;
    healthTracker.markRunStarted();
    try {
      const result = await recover();
      healthTracker.markSucceeded(result);
      if (result.released) console.info(JSON.stringify({ event: 'expired_inventory_recovered', ...result }));
      if (result.awaitingProvider) console.warn(JSON.stringify({ event: 'inventory_recovery_waiting_for_provider', orders: result.awaitingProvider }));
    } catch (error) {
      const transactionUnavailable = error instanceof InventoryTransactionUnavailable;
      healthTracker.markFailed(transactionUnavailable);
      if (transactionUnavailable) {
        console.error(JSON.stringify({ event: 'inventory_recovery_disabled', reason: error.reason }));
      } else {
        console.error(JSON.stringify({ event: 'inventory_recovery_failed', error: error instanceof Error ? error.name : 'unknown' }));
      }
    }
  };

  void run();
  timer = setInterval(() => { void run(); }, intervalMs);
  timer.unref();
  return timer;
}
