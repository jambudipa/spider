/**
 * PostgresStorageBackend round-trip test against an in-memory client that
 * answers like the `pg` driver: JSONB comes back parsed and TIMESTAMP comes
 * back as a `Date` (docs/bugs.md #25).
 */

import { describe, expect, it } from 'vitest';
import { Effect, Option } from 'effect';
import {
  PostgresStorageBackend,
  type DatabaseClientInterface,
} from '../../../lib/Resumability/backends/PostgresStorageBackend.js';
import {
  SpiderState,
  SpiderStateKey,
} from '../../../lib/Scheduler/SpiderScheduler.service.js';

type SessionRow = { id: string; name: string; created_at: Date; state_data: unknown };

/** Answers the session INSERT and the two session SELECTs; other SQL is a no-op. */
const memoryPg = (): DatabaseClientInterface => {
  const sessions = new Map<string, SessionRow>();
  return {
    query: async <T,>(sql: string, params: readonly unknown[] = []) => {
      const rows = (r: unknown[]) => ({ rows: r as T[], rowCount: r.length });
      if (/INSERT INTO\s+\S*sessions/.test(sql)) {
        const [id, name, createdAt, json] = params as [string, string, string, string];
        sessions.set(id, { id, name, created_at: new Date(createdAt), state_data: JSON.parse(json) });
        return rows([]);
      }
      if (/SELECT state_data\s+FROM\s+\S*sessions/.test(sql)) {
        const row = sessions.get(params[0] as string);
        return rows(row ? [{ state_data: row.state_data }] : []);
      }
      if (/SELECT id, name, created_at/.test(sql)) {
        return rows([...sessions.values()].map(({ id, name, created_at }) => ({ id, name, created_at })));
      }
      return rows([]);
    },
  };
};

describe('PostgresStorageBackend', () => {
  it('should load and list a state that saveState wrote when the driver returns Dates', async () => {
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
    const backend = new PostgresStorageBackend(memoryPg());
    const { loaded, sessions } = await Effect.runPromise(
      Effect.gen(function* () {
        yield* backend.saveState(key, state);
        return {
          loaded: yield* backend.loadState(key),
          sessions: yield* backend.listSessions(),
        };
      })
    );
    expect(Option.getOrThrow(loaded)).toEqual(state);
    expect(sessions).toEqual([key]);
  });
});
