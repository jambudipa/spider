/**
 * RedisStorageBackend round-trip test against an in-memory client.
 */

import { describe, expect, it } from 'vitest';
import { Effect, Option } from 'effect';
import {
  RedisStorageBackend,
  type RedisClientInterface,
} from '../../../lib/Resumability/backends/RedisStorageBackend.js';
import {
  SpiderState,
  SpiderStateKey,
} from '../../../lib/Scheduler/SpiderScheduler.service.js';

/** Implements the commands that saveState and loadState use; zadd is a no-op. */
const memoryRedis = (): RedisClientInterface => {
  const store = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const hash = (k: string) => hashes.get(k) ?? hashes.set(k, new Map()).get(k)!;
  const unused = () => Promise.reject(new Error('not used by this test'));
  return {
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => void store.set(k, v),
    del: async (k) => void store.delete(k),
    exists: async (k) => store.has(k),
    hget: async (k, f) => hash(k).get(f) ?? null,
    hset: async (k, f, v) => void hash(k).set(f, v),
    hdel: async (k, f) => void hash(k).delete(f),
    hgetall: async (k) => Object.fromEntries(hash(k)),
    zadd: async () => undefined,
    zrange: unused,
    zrangebyscore: unused,
    zrem: unused,
    zremrangebyscore: unused,
    keys: unused,
  };
};

describe('RedisStorageBackend', () => {
  it('should load a state that saveState wrote', async () => {
    const key = new SpiderStateKey({
      id: 'session-1',
      timestamp: new Date('2026-01-01T00:00:00Z'),
      name: 'Round trip',
    });
    const state = new SpiderState({
      key,
      pendingRequests: [],
      visitedFingerprints: [],
      totalProcessed: 0,
    });
    const backend = new RedisStorageBackend(memoryRedis());
    const loaded = await Effect.runPromise(
      Effect.gen(function* () {
        yield* backend.saveState(key, state);
        return yield* backend.loadState(key);
      })
    );
    expect(Option.getOrThrow(loaded)).toEqual(state);
  });
});
