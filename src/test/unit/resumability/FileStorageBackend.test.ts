/**
 * FileStorageBackend round-trip tests (docs/bugs.md #3).
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Effect, Option } from 'effect';
import { FileStorageBackend } from '../../../lib/Resumability/backends/FileStorageBackend.js';
import {
  PriorityRequest,
  SpiderState,
  SpiderStateKey,
} from '../../../lib/Scheduler/SpiderScheduler.service.js';
import { StateDelta } from '../../../lib/Resumability/types.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const key = new SpiderStateKey({
  id: 'session-1',
  timestamp: new Date('2026-01-01T00:00:00Z'),
  name: 'Round trip',
});
const state = new SpiderState({
  key,
  pendingRequests: [
    new PriorityRequest({
      request: { url: 'https://example.com/a', depth: 1 },
      priority: 2,
      timestamp: new Date('2026-01-01T00:00:01Z'),
      fingerprint: 'https://example.com/a:1',
    }),
  ],
  visitedFingerprints: ['https://example.com/:0'],
  totalProcessed: 1,
});

describe('FileStorageBackend', () => {
  it('should load and list a state that saveState wrote', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'spider-fsb-'));
    dirs.push(dir);
    const backend = new FileStorageBackend(dir);
    const { loaded, sessions } = await Effect.runPromise(
      Effect.gen(function* () {
        yield* backend.initialize();
        yield* backend.saveState(key, state);
        return {
          loaded: yield* backend.loadState(key),
          sessions: yield* backend.listSessions(),
        };
      })
    );
    expect(Option.getOrThrow(loaded)).toEqual(state);
    expect(sessions.map((k) => k.id)).toEqual(['session-1']);
  });

  it('should load the deltas and the snapshot that it wrote', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'spider-fsb-'));
    dirs.push(dir);
    const backend = new FileStorageBackend(dir);
    const delta = new StateDelta({
      stateKey: key.id,
      sequence: 1,
      timestamp: new Date('2026-01-01T00:00:02Z'),
      operation: { type: 'dequeue', fingerprint: 'https://example.com/a:1' },
    });
    const { deltas, snapshot } = await Effect.runPromise(
      Effect.gen(function* () {
        yield* backend.initialize();
        yield* backend.saveState(key, state);
        yield* backend.saveDelta(delta);
        yield* backend.saveSnapshot(key, state, 1);
        return {
          deltas: yield* backend.loadDeltas(key),
          snapshot: yield* backend.loadLatestSnapshot(key),
        };
      })
    );
    expect(deltas).toEqual([delta]);
    expect(Option.getOrThrow(snapshot)).toEqual({ state, sequence: 1 });
  });
});
