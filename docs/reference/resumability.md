---
title: Resumability reference
doc-type: reference
sources: [src/lib/Resumability/Resumability.service.ts, src/lib/Resumability/types.ts, src/lib/Resumability/strategies.ts, src/lib/Resumability/backends/FileStorageBackend.ts, src/lib/Resumability/backends/PostgresStorageBackend.ts]
---

# Resumability reference

> **TL;DR:** The resumability module saves and restores crawl state. `ResumabilityService` combines a `StorageBackend` (file or PostgreSQL) with a `PersistenceStrategy` (full state, delta, hybrid or automatic). `ResumabilityConfigs` builds common configurations, and `createStateOperation` builds the value that the service persists. `SpiderService` does not call this service. Its `crawl` option `saveState` and its `resume` take a `StatePersistence` directly; a `FileStorageBackend` is one.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | Values: `ResumabilityService`, `ResumabilityConfigs`, `createStateOperation`, `FileStorageBackend`, `PostgresStorageBackend`, `FullStatePersistence`, `DeltaPersistence`, `HybridPersistence`, `StateDelta`, `ResumabilityError`, `DEFAULT_HYBRID_CONFIG` |
| `@jambudipa/spider` | Types only: `ResumabilityConfig`, `DatabaseClientInterface`, `PostgresStorageConfig`, `HybridPersistenceConfig`, `PersistenceStrategy`, `StateOperation`, `StorageBackend`, `StorageCapabilities` |

The package exports no Redis backend class and no Redis client type. `ResumabilityConfigs.redis` exists, but its client parameter type is not exported.

`SpiderStateKey`, `SpiderState` and `PriorityRequest` are part of these contracts. They are documented in [Scheduler](./scheduler.md).

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`ResumabilityConfig`](#resumabilityconfig) | Interface | Strategy name, backend and optional hybrid settings. |
| [`ResumabilityService`](#resumabilityservice) | Effect service | Persists, restores, cleans up and lists sessions. |
| [`ResumabilityConfigs`](#resumabilityconfigs) | Object of factories | Builds a `ResumabilityConfig` for a file, Redis or PostgreSQL backend. |
| [`createStateOperation`](#createstateoperation) | Function | Builds a `StateOperation`. |
| [`FileStorageBackend`](#filestoragebackend) | Class | Stores JSON files below a base directory. |
| [`DatabaseClientInterface`](#databaseclientinterface) | Interface | The query adapter that `PostgresStorageBackend` uses. |
| [`PostgresStorageBackend`](#postgresstoragebackend) | Class | Stores state in three PostgreSQL tables. |
| [`PostgresStorageConfig`](#postgresstorageconfig) | Interface | Schema, table prefix and table creation settings. |
| [`FullStatePersistence`](#fullstatepersistence) | Class | Saves the complete state on each operation. |
| [`DeltaPersistence`](#deltapersistence) | Class | Saves each change and replays changes on restore. |
| [`HybridPersistence`](#hybridpersistence) | Class | Saves changes with periodic snapshots. |
| [`DEFAULT_HYBRID_CONFIG`](#default_hybrid_config) | Constant | Default `HybridPersistenceConfig`. |
| [`HybridPersistenceConfig`](#hybridpersistenceconfig) | Interface | Snapshot, compaction and batch settings. |
| [`PersistenceStrategy`](#persistencestrategy) | Interface | The contract of a strategy. |
| [`ResumabilityError`](#resumabilityerror) | Tagged error | The failure of every persistence operation. |
| [`StateDelta`](#statedelta) | Schema class | One ordered state change. |
| [`StateOperation`](#stateoperation) | Interface | A change plus the resulting state. |
| [`StorageBackend`](#storagebackend) | Interface | The contract of a backend. |
| [`StorageCapabilities`](#storagecapabilities) | Interface | Backend features that `'auto'` uses to select a strategy. |

## ResumabilityConfig

<!-- snippet-check: context
{
  "before": [
    "import { HybridPersistenceConfig, StorageBackend } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface ResumabilityConfig {
  strategy: 'full-state' | 'delta' | 'hybrid' | 'auto';
  backend: StorageBackend;
  hybridConfig?: HybridPersistenceConfig;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `strategy` | `'full-state' \| 'delta' \| 'hybrid' \| 'auto'` | Yes | None | Selects the strategy class. See the table below. |
| `backend` | `StorageBackend` | Yes | None | The storage. The service calls `initialize()` on it during configuration. |
| `hybridConfig` | `HybridPersistenceConfig` | No | `DEFAULT_HYBRID_CONFIG` | Read only when the selected strategy is `HybridPersistence`. |

| `strategy` | Selected class |
| --- | --- |
| `'full-state'` | `FullStatePersistence` |
| `'delta'` | `DeltaPersistence` |
| `'hybrid'` | `HybridPersistence` |
| `'auto'` | `HybridPersistence` when `supportsDelta` and `supportsSnapshot` are both `true`; else `DeltaPersistence` when `supportsDelta` is `true`; else `FullStatePersistence`. |

```ts
import {
  DEFAULT_HYBRID_CONFIG,
  FileStorageBackend,
  type ResumabilityConfig,
} from '@jambudipa/spider';

const config: ResumabilityConfig = {
  strategy: 'hybrid',
  backend: new FileStorageBackend('./spider-state'),
  hybridConfig: { ...DEFAULT_HYBRID_CONFIG, snapshotInterval: 200 },
};
```

## ResumabilityService

An Effect service. Service key: `@jambudipa.io/ResumabilityService`. The service starts unconfigured. Every method except `configure` and `reconfigure` fails with `ResumabilityError` until `configure` succeeds.

<!-- snippet-check: skip signature shorthand: service shape written as a bare object type -->
```ts
class ResumabilityService {
  static readonly layer: Layer.Layer<ResumabilityService>;
  static fromConfig(
    config: ResumabilityConfig
  ): Effect.Effect<ResumabilityService['Service'], ResumabilityError>;
}

// Service shape
{
  configure(config: ResumabilityConfig): Effect.Effect<void, ResumabilityError>;
  persistOperation(operation: StateOperation): Effect.Effect<void, ResumabilityError>;
  restore(key: SpiderStateKey): Effect.Effect<Option.Option<SpiderState>, ResumabilityError>;
  cleanup(key: SpiderStateKey): Effect.Effect<void, ResumabilityError>;
  listSessions(): Effect.Effect<readonly SpiderStateKey[], ResumabilityError>;
  getInfo(): Effect.Effect<{
    strategy: { name: string; description: string; capabilities: string[] };
    backend: { name: string; capabilities: StorageCapabilities };
  }, ResumabilityError>;
  reconfigure(config: ResumabilityConfig): Effect.Effect<void, ResumabilityError>;
}
```

| Member | Contract |
| --- | --- |
| `layer` | Provides an unconfigured service. No requirements. |
| `fromConfig(config)` | An `Effect`, not a `Layer`. It builds a new service from `layer`, calls `configure(config)` and succeeds with the configured service. |
| `configure(config)` | Calls `config.backend.initialize()`, then creates the strategy. |
| `persistOperation(operation)` | Passes the operation to the strategy's `persist`. |
| `restore(key)` | Passes the key to the strategy's `restore`. `Option.none()` when the backend has no state for the key. |
| `cleanup(key)` | Passes the key to the strategy's `cleanup`. |
| `listSessions()` | Calls the backend's `listSessions`. Fails when the backend does not implement it. |
| `getInfo()` | Returns the strategy's `getInfo()` and the backend name and capabilities. |
| `reconfigure(config)` | Calls `cleanup()` on the current backend, when one exists, then calls `configure(config)`. |

**Failures:** `ResumabilityError` with `operation` set to the method name when the service is unconfigured. Backend and strategy failures pass through unchanged.

```ts
import { Effect, Option } from 'effect';
import {
  ResumabilityConfigs,
  ResumabilityService,
  SpiderStateKey,
} from '@jambudipa/spider';

const key = new SpiderStateKey({
  id: 'docs-crawl',
  timestamp: new Date('2026-01-01T00:00:00Z'),
  name: 'Docs crawl',
});

export const restoreSession = Effect.gen(function* () {
  const resumability = yield* ResumabilityService.fromConfig(
    ResumabilityConfigs.file('./spider-state')
  );
  const restored = yield* resumability.restore(key);
  return Option.match(restored, {
    onNone: () => 'no saved state',
    onSome: (state) => `${state.pendingRequests.length} requests pending`,
  });
});

export const configureLater = Effect.gen(function* () {
  const resumability = yield* ResumabilityService;
  yield* resumability.configure(ResumabilityConfigs.file('./spider-state', 'full-state'));
  const info = yield* resumability.getInfo();
  return info.strategy.name; // 'FullStatePersistence'
}).pipe(Effect.provide(ResumabilityService.layer));
```

## ResumabilityConfigs

An object with three factory functions. Each returns a `ResumabilityConfig` without `hybridConfig`.

```ts
const ResumabilityConfigs: {
  file(
    baseDir: string,
    strategy?: 'full-state' | 'delta' | 'hybrid' | 'auto'
  ): ResumabilityConfig;
  redis(
    redisClient: RedisClientInterface,
    strategy?: 'full-state' | 'delta' | 'hybrid' | 'auto',
    keyPrefix?: string
  ): ResumabilityConfig;
  postgres(
    dbClient: DatabaseClientInterface,
    strategy?: 'full-state' | 'delta' | 'hybrid' | 'auto',
    config?: PostgresStorageConfig
  ): ResumabilityConfig;
};
```

| Factory | Backend | Default `strategy` | Other defaults |
| --- | --- | --- | --- |
| `file(baseDir, strategy?)` | `new FileStorageBackend(baseDir)` | `'auto'` | None. With this backend, `'auto'` selects `HybridPersistence`. |
| `redis(redisClient, strategy?, keyPrefix?)` | An internal Redis backend | `'hybrid'` | `keyPrefix` is `'spider'`. The `RedisClientInterface` type is not exported from the package. |
| `postgres(dbClient, strategy?, config?)` | `new PostgresStorageBackend(dbClient, config)` | `'hybrid'` | See [`PostgresStorageConfig`](#postgresstorageconfig). |

```ts
import { ResumabilityConfigs } from '@jambudipa/spider';

const fileConfig = ResumabilityConfigs.file('./spider-state'); // strategy: 'auto'
```

## createStateOperation

Builds a `StateOperation` from a change and the state after that change.

<!-- snippet-check: context
{
  "before": [
    "import { SpiderState, StateDelta, StateOperation } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const createStateOperation: (
  delta: StateDelta,
  resultingState: SpiderState,
  shouldSnapshot?: boolean
) => StateOperation;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `delta` | `StateDelta` | Yes | None | The change. |
| `resultingState` | `SpiderState` | Yes | None | The complete state after the change. |
| `shouldSnapshot` | `boolean` | No | `false` | Asks `HybridPersistence` for a snapshot. Other strategies ignore it. |

```ts
import { Effect } from 'effect';
import {
  createStateOperation,
  ResumabilityConfigs,
  ResumabilityService,
  SpiderState,
  SpiderStateKey,
  StateDelta,
} from '@jambudipa/spider';

const key = new SpiderStateKey({ id: 'docs-crawl', timestamp: new Date(), name: 'Docs crawl' });

const delta = new StateDelta({
  stateKey: key.id,
  sequence: 1,
  timestamp: new Date(),
  operation: { type: 'mark_visited', fingerprint: 'https://example.com/:0' },
});
const state = new SpiderState({
  key,
  pendingRequests: [],
  visitedFingerprints: ['https://example.com/:0'],
  totalProcessed: 1,
});

export const persistOne = Effect.gen(function* () {
  const resumability = yield* ResumabilityService.fromConfig(
    ResumabilityConfigs.file('./spider-state')
  );
  yield* resumability.persistOperation(createStateOperation(delta, state));
});
```

## FileStorageBackend

A `StorageBackend` that writes JSON files. It implements every optional method.

<!-- snippet-check: skip signature shorthand: member summary of a class, not its full declaration -->
```ts
class FileStorageBackend implements StorageBackend {
  constructor(baseDir: string);
  readonly name: 'FileStorageBackend';
  readonly capabilities: StorageCapabilities;
}
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `baseDir` | `string` | Yes | None | Root directory. `initialize()` creates it and `baseDir/sessions` recursively. |

| Capability | Value |
| --- | --- |
| `supportsDelta` | `true` |
| `supportsSnapshot` | `true` |
| `supportsStreaming` | `false` |
| `supportsConcurrency` | `false` |
| `latency` | `'low'` |

Directory layout, with `<id>` from `SpiderStateKey.id` (or `StateDelta.stateKey` for deltas):

```text
baseDir/
  sessions/
    <id>/
      state.json       # saveState / loadState
      snapshot.json    # saveSnapshot / loadLatestSnapshot (latest only)
      deltas/
        000001.json    # one file per delta; sequence padded to six digits
```

| Method | Behaviour |
| --- | --- |
| `initialize()` | Creates `baseDir` and `baseDir/sessions`. |
| `cleanup()` | Does nothing. Files stay on disk. |
| `loadState(key)` | `Option.none()` when `state.json` does not exist. |
| `deleteState(key)` | Removes the whole session directory, including snapshot and deltas. |
| `compactDeltas(key, beforeSequence)` | Deletes delta files with a sequence lower than `beforeSequence`. |
| `listSessions()` | Returns one key for each session directory that holds a valid `state.json`. The key uses the directory name as both `id` and `name`, and the current time as `timestamp`. |

**Failures:** `ResumabilityError` with the method name as `operation` for a file-system error other than a missing file, and for a JSON decode error.

```ts
import { Effect } from 'effect';
import { FileStorageBackend } from '@jambudipa/spider';

const backend = new FileStorageBackend('./spider-state');

export const listSessions = Effect.gen(function* () {
  yield* backend.initialize();
  return yield* backend.listSessions();
});
```

## DatabaseClientInterface

The adapter that `PostgresStorageBackend` sends SQL through. The caller owns the client and its connections.

```ts
interface DatabaseClientInterface {
  query<T = unknown>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<{ rows: readonly T[]; rowCount: number }>;
  transaction?<T>(
    callback: (client: DatabaseClientInterface) => Promise<T>
  ): Promise<T>;
}
```

| Member | Required | Contract |
| --- | --- | --- |
| `query` | Yes | Runs SQL with `$1`-style positional parameters. |
| `transaction` | No | When present, `deleteState` runs its three deletes inside it. When absent, the deletes run as separate queries. |

```ts
import type { DatabaseClientInterface } from '@jambudipa/spider';

// A pg-style pool supplied by your application.
declare const pool: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>;
};

const db: DatabaseClientInterface = {
  query: async <T = unknown>(sql: string, params?: readonly unknown[]) => {
    const result = await pool.query(sql, params ? [...params] : undefined);
    return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
  },
};
```

## PostgresStorageBackend

A `StorageBackend` that stores state in PostgreSQL. It implements every optional method.

<!-- snippet-check: skip signature shorthand: member summary of a class, not its full declaration -->
```ts
class PostgresStorageBackend implements StorageBackend {
  constructor(db: DatabaseClientInterface, config?: PostgresStorageConfig);
  readonly db: DatabaseClientInterface;
  readonly name: 'PostgresStorageBackend';
  readonly capabilities: StorageCapabilities;
}
```

| Capability | Value |
| --- | --- |
| `supportsDelta` | `true` |
| `supportsSnapshot` | `true` |
| `supportsStreaming` | `true` |
| `supportsConcurrency` | `true` |
| `latency` | `'medium'` |

Tables are named `<schema>.<tablePrefix>_<table>`. With the defaults, the names are `public.spider_sessions`, `public.spider_deltas` and `public.spider_snapshots`.

| Table | Columns |
| --- | --- |
| `_sessions` | `id VARCHAR(255) PRIMARY KEY`, `name VARCHAR(255) NOT NULL`, `created_at TIMESTAMP NOT NULL`, `state_data JSONB`, `updated_at TIMESTAMP DEFAULT NOW()` |
| `_deltas` | `id SERIAL PRIMARY KEY`, `session_id VARCHAR(255) NOT NULL`, `sequence_number BIGINT NOT NULL`, `operation_type VARCHAR(50) NOT NULL`, `operation_data JSONB NOT NULL`, `created_at TIMESTAMP DEFAULT NOW()`, `UNIQUE(session_id, sequence_number)` |
| `_snapshots` | `id SERIAL PRIMARY KEY`, `session_id VARCHAR(255) NOT NULL`, `sequence_number BIGINT NOT NULL`, `state_data JSONB NOT NULL`, `created_at TIMESTAMP DEFAULT NOW()` |

| Method | Behaviour |
| --- | --- |
| `initialize()` | When `autoCreateTables` is `true`, runs `CREATE TABLE IF NOT EXISTS` for the three tables and `CREATE INDEX IF NOT EXISTS` for three indexes. Otherwise does nothing. |
| `cleanup()` | Does nothing. The caller closes the client. |
| `saveState(key, state)` | Inserts the session row, or updates `state_data` and `updated_at` when the `id` exists. |
| `saveDelta(delta)` | Inserts one row. A duplicate session and sequence pair is ignored. |
| `deleteState(key)` | Deletes the session's snapshots, deltas and session row. |

**Failures:** `ResumabilityError` with the method name as `operation` when a query rejects or a value does not encode or decode.

```ts
import {
  PostgresStorageBackend,
  ResumabilityConfigs,
  type DatabaseClientInterface,
} from '@jambudipa/spider';

declare const db: DatabaseClientInterface;

const backend = new PostgresStorageBackend(db, { schema: 'crawler', tablePrefix: 'docs' });
const config = ResumabilityConfigs.postgres(db, 'hybrid', { schema: 'crawler', tablePrefix: 'docs' });
```

## PostgresStorageConfig

```ts
interface PostgresStorageConfig {
  tablePrefix?: string;
  schema?: string;
  autoCreateTables?: boolean;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `tablePrefix` | `string` | No | `'spider'` | Prefix of each table and index name. An empty string also gives `'spider'`. |
| `schema` | `string` | No | `'public'` | PostgreSQL schema of the tables. An empty string also gives `'public'`. |
| `autoCreateTables` | `boolean` | No | `true` | Whether `initialize()` creates the tables and indexes. |

The values go into SQL text without quoting. Use values that are valid unquoted PostgreSQL identifiers.

## FullStatePersistence

A `PersistenceStrategy` that saves the complete `resultingState` on every operation.

<!-- snippet-check: skip signature shorthand: member summary of a class, not its full declaration -->
```ts
class FullStatePersistence implements PersistenceStrategy {
  constructor(backend: StorageBackend);
}
```

| Method | Backend method used | Fails when the backend lacks it |
| --- | --- | --- |
| `persist(operation)` | `saveState(operation.resultingState.key, operation.resultingState)` | Yes |
| `restore(key)` | `loadState(key)` | Yes |
| `cleanup(key)` | `deleteState(key)` | Yes |

`getInfo().name` is `'FullStatePersistence'`.

```ts
import { Effect, Option } from 'effect';
import { FileStorageBackend, FullStatePersistence, type SpiderStateKey } from '@jambudipa/spider';

const strategy = new FullStatePersistence(new FileStorageBackend('./spider-state'));
export const hasState = (key: SpiderStateKey) =>
  strategy.restore(key).pipe(Effect.map(Option.isSome));
```

## DeltaPersistence

A `PersistenceStrategy` that saves only `operation.delta` and rebuilds state by replay.

<!-- snippet-check: skip signature shorthand: member summary of a class, not its full declaration -->
```ts
class DeltaPersistence implements PersistenceStrategy {
  constructor(backend: StorageBackend);
  reconstructStateFromDeltas(
    key: SpiderStateKey,
    deltas: ReadonlyArray<StateDelta>
  ): Effect.Effect<SpiderState, ResumabilityError>;
}
```

| Method | Behaviour |
| --- | --- |
| `persist(operation)` | Calls `saveDelta(operation.delta)`. Fails when the backend lacks `saveDelta`. |
| `restore(key)` | Calls `loadDeltas(key)`. `Option.none()` when no deltas exist; else the replayed state. Fails when the backend lacks `loadDeltas`. |
| `cleanup(key)` | Loads the deltas and compacts below the highest sequence plus one. Fails when the backend lacks `loadDeltas` or `compactDeltas`. |
| `reconstructStateFromDeltas(key, deltas)` | Sorts by `sequence` and replays from an empty state. |

| Delta `operation.type` | Replay effect |
| --- | --- |
| `'enqueue'` | Appends `request` to `pendingRequests`. |
| `'dequeue'` | Removes the first pending request with the same `fingerprint` and adds 1 to `totalProcessed`. No change when none matches. |
| `'mark_visited'` | Appends `fingerprint` to `visitedFingerprints` when it is not already present. |

`getInfo().name` is `'DeltaPersistence'`.

```ts
import { DeltaPersistence, FileStorageBackend } from '@jambudipa/spider';

const strategy = new DeltaPersistence(new FileStorageBackend('./spider-state'));
```

## HybridPersistence

A `PersistenceStrategy` that saves deltas and periodic snapshots. Counters and the delta batch live in the instance; a new instance starts from zero.

<!-- snippet-check: skip signature shorthand: member summary of a class, not its full declaration -->
```ts
class HybridPersistence implements PersistenceStrategy {
  constructor(backend: StorageBackend, config?: HybridPersistenceConfig);
}
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `backend` | `StorageBackend` | Yes | None | Needs `saveSnapshot` and `saveDelta` or `saveDeltas`. |
| `config` | `HybridPersistenceConfig` | No | `DEFAULT_HYBRID_CONFIG` | See [`HybridPersistenceConfig`](#hybridpersistenceconfig). |

`persist(operation)` takes a snapshot when one of these is true:

- `operation.shouldSnapshot` is `true`.
- The operation count is a multiple of `snapshotInterval`.
- The operation count minus the sequence of the last snapshot is at least `maxDeltasBeforeSnapshot`.

A snapshot calls `saveSnapshot(key, resultingState, delta.sequence)`. When `compactionEnabled` is `true` and the backend has `compactDeltas`, it compacts below that sequence. A snapshot clears the pending batch.

Without a snapshot, the delta is saved at once when `batchDeltas` is `false`. When `batchDeltas` is `true`, the delta joins the batch, and the batch is written when it holds `deltaBatchSize` deltas. The batch uses `saveDeltas` when present, else `saveDelta` for each delta.

| Method | Behaviour |
| --- | --- |
| `restore(key)` | Loads the latest snapshot when the backend has `loadLatestSnapshot`, then applies deltas from the snapshot sequence plus one. Without a snapshot, it replays all deltas. `Option.none()` when there is neither. Without `loadDeltas`, it returns the snapshot, or fails when there is none. |
| `cleanup(key)` | Writes the pending batch, then calls `deleteState(key)` and `compactDeltas(key, Number.MAX_SAFE_INTEGER)` when the backend has them. |

**Failures:** `ResumabilityError` when the backend lacks a method that the selected path needs.

`getInfo().name` is `'HybridPersistence'`.

```ts
import { DEFAULT_HYBRID_CONFIG, FileStorageBackend, HybridPersistence } from '@jambudipa/spider';

const strategy = new HybridPersistence(new FileStorageBackend('./spider-state'), {
  ...DEFAULT_HYBRID_CONFIG,
  batchDeltas: false,
});
```

## DEFAULT_HYBRID_CONFIG

<!-- snippet-check: context
{
  "before": [
    "import { HybridPersistenceConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
const DEFAULT_HYBRID_CONFIG: HybridPersistenceConfig = {
  snapshotInterval: 1000,
  maxDeltasBeforeSnapshot: 500,
  compactionEnabled: true,
  batchDeltas: true,
  deltaBatchSize: 10,
};
```

`ResumabilityService` and `HybridPersistence` use this value when no `hybridConfig` or `config` is given.

## HybridPersistenceConfig

```ts
interface HybridPersistenceConfig {
  readonly snapshotInterval: number;
  readonly maxDeltasBeforeSnapshot: number;
  readonly compactionEnabled: boolean;
  readonly batchDeltas: boolean;
  readonly deltaBatchSize: number;
}
```

| Field | Type | Default | Contract |
| --- | --- | --- | --- |
| `snapshotInterval` | `number` | `1000` | Take a snapshot when the operation count is a multiple of this value. |
| `maxDeltasBeforeSnapshot` | `number` | `500` | Take a snapshot when the operation count minus the last snapshot sequence reaches this value. |
| `compactionEnabled` | `boolean` | `true` | Delete deltas below the snapshot sequence after each snapshot. |
| `batchDeltas` | `boolean` | `true` | Hold deltas in memory and write them in batches. |
| `deltaBatchSize` | `number` | `10` | Batch size that triggers a write. |

All fields are required in the type. Spread `DEFAULT_HYBRID_CONFIG` to change one field.

## PersistenceStrategy

The contract that the three strategy classes implement. A custom strategy can implement it, but `ResumabilityConfig.strategy` accepts only the four names, so `ResumabilityService` cannot use a custom strategy.

<!-- snippet-check: context
{
  "before": [
    "import { ResumabilityError, SpiderState, SpiderStateKey, StateOperation } from '@jambudipa/spider'",
    "import { Effect, Option } from 'effect'"
  ]
}
-->
```ts
interface PersistenceStrategy {
  persist(operation: StateOperation): Effect.Effect<void, ResumabilityError>;
  restore(key: SpiderStateKey): Effect.Effect<Option.Option<SpiderState>, ResumabilityError>;
  cleanup(key: SpiderStateKey): Effect.Effect<void, ResumabilityError>;
  getInfo(): {
    readonly name: string;
    readonly description: string;
    readonly capabilities: string[];
  };
}
```

## ResumabilityError

The failure type of every persistence operation in this module. It is exported as `ResumabilityError`, and its `_tag` is `'PersistenceError'`.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'"
  ]
}
-->
```ts
class ResumabilityError extends Data.TaggedError('PersistenceError')<{
  readonly message: string;
  readonly cause?: unknown;
  readonly operation?: string;
}> {}
```

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | Human-readable description. |
| `cause` | `unknown` | The underlying error, when one exists. |
| `operation` | `string` | The method or step that failed, for example `'restore'` or `'saveState'`. |

The package also exports a separate `PersistenceError` class with the same `_tag` and a required `operation` (see [Errors](./errors.md)). `Effect.catchTag('PersistenceError', …)` catches both; `instanceof` tells them apart.

```ts
import { Effect } from 'effect';
import { ResumabilityConfigs, ResumabilityService, SpiderStateKey } from '@jambudipa/spider';

declare const key: SpiderStateKey;

export const safeRestore = Effect.gen(function* () {
  const resumability = yield* ResumabilityService.fromConfig(ResumabilityConfigs.file('./spider-state'));
  return yield* resumability.restore(key);
}).pipe(
  Effect.catchTag('PersistenceError', (error) =>
    Effect.logWarning(`persistence failed during ${error.operation ?? 'unknown'}: ${error.message}`)
  )
);
```

## StateDelta

A `Schema.Class` for one ordered change. Construct it with `new StateDelta({...})`; the constructor validates the fields.

<!-- snippet-check: context
{
  "before": [
    "import { PriorityRequest } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class StateDelta {
  readonly stateKey: string;
  readonly sequence: number;
  readonly timestamp: Date;
  readonly operation:
    | { readonly type: 'enqueue'; readonly request: PriorityRequest }
    | { readonly type: 'dequeue'; readonly fingerprint: string }
    | { readonly type: 'mark_visited'; readonly fingerprint: string };
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `stateKey` | `string` | The session `id`, not a `SpiderStateKey`. `FileStorageBackend` uses it as the session directory name. |
| `sequence` | `number` | Order of the change. Replay sorts by it. |
| `timestamp` | `Date` | When the change was made. |
| `operation` | Union | See the replay table under [`DeltaPersistence`](#deltapersistence). |

## StateOperation

<!-- snippet-check: context
{
  "before": [
    "import { SpiderState, StateDelta } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface StateOperation {
  readonly delta: StateDelta;
  readonly resultingState: SpiderState;
  readonly shouldSnapshot: boolean;
}
```

| Field | Read by |
| --- | --- |
| `delta` | `DeltaPersistence`, `HybridPersistence` |
| `resultingState` | `FullStatePersistence`, `HybridPersistence` snapshots |
| `shouldSnapshot` | `HybridPersistence` |

Build one with [`createStateOperation`](#createstateoperation).

## StorageBackend

The contract of a storage backend. `name`, `capabilities`, `initialize` and `cleanup` are required. Every other method is optional; a strategy fails with `ResumabilityError` when it needs a missing method.

<!-- snippet-check: context
{
  "before": [
    "import { ResumabilityError, SpiderState, SpiderStateKey, StateDelta, StorageCapabilities } from '@jambudipa/spider'",
    "import { Effect, Option } from 'effect'"
  ]
}
-->
```ts
interface StorageBackend {
  readonly capabilities: StorageCapabilities;
  readonly name: string;
  initialize(): Effect.Effect<void, ResumabilityError>;
  cleanup(): Effect.Effect<void, ResumabilityError>;

  saveState?(key: SpiderStateKey, state: SpiderState): Effect.Effect<void, ResumabilityError>;
  loadState?(key: SpiderStateKey): Effect.Effect<Option.Option<SpiderState>, ResumabilityError>;
  deleteState?(key: SpiderStateKey): Effect.Effect<void, ResumabilityError>;

  saveDelta?(delta: StateDelta): Effect.Effect<void, ResumabilityError>;
  saveDeltas?(deltas: readonly StateDelta[]): Effect.Effect<void, ResumabilityError>;
  loadDeltas?(key: SpiderStateKey, fromSequence?: number): Effect.Effect<readonly StateDelta[], ResumabilityError>;

  saveSnapshot?(key: SpiderStateKey, state: SpiderState, sequence: number): Effect.Effect<void, ResumabilityError>;
  loadLatestSnapshot?(key: SpiderStateKey): Effect.Effect<Option.Option<{ state: SpiderState; sequence: number }>, ResumabilityError>;

  compactDeltas?(key: SpiderStateKey, beforeSequence: number): Effect.Effect<void, ResumabilityError>;
  listSessions?(): Effect.Effect<readonly SpiderStateKey[], ResumabilityError>;
}
```

| Method | Contract |
| --- | --- |
| `loadDeltas(key, fromSequence?)` | Returns deltas with a sequence at or above `fromSequence`. |
| `compactDeltas(key, beforeSequence)` | Deletes deltas with a sequence below `beforeSequence`. |
| `saveSnapshot(key, state, sequence)` | `sequence` is the last delta that the snapshot includes. |

| Strategy | Methods it needs |
| --- | --- |
| `FullStatePersistence` | `saveState`, `loadState`, `deleteState` |
| `DeltaPersistence` | `saveDelta`, `loadDeltas`, `compactDeltas` |
| `HybridPersistence` | `saveSnapshot`; `saveDelta` or `saveDeltas`; optionally `loadLatestSnapshot`, `loadDeltas`, `compactDeltas`, `deleteState` |

```ts
import { Effect, Option } from 'effect';
import type { SpiderState, StorageBackend } from '@jambudipa/spider';

const memory = new Map<string, SpiderState>();

export const memoryBackend: StorageBackend = {
  name: 'MemoryBackend',
  capabilities: {
    supportsDelta: false,
    supportsSnapshot: false,
    supportsStreaming: false,
    supportsConcurrency: false,
    latency: 'low',
  },
  initialize: () => Effect.void,
  cleanup: () => Effect.void,
  saveState: (key, state) => Effect.sync(() => void memory.set(key.id, state)),
  loadState: (key) => Effect.sync(() => Option.fromNullishOr(memory.get(key.id))),
  deleteState: (key) => Effect.sync(() => void memory.delete(key.id)),
};
// With strategy 'auto', this backend selects FullStatePersistence.
```

## StorageCapabilities

```ts
interface StorageCapabilities {
  readonly supportsDelta: boolean;
  readonly supportsSnapshot: boolean;
  readonly supportsStreaming: boolean;
  readonly supportsConcurrency: boolean;
  readonly latency: 'low' | 'medium' | 'high';
}
```

| Field | Read by the package |
| --- | --- |
| `supportsDelta` | Yes, by the `'auto'` strategy selection. |
| `supportsSnapshot` | Yes, by the `'auto'` strategy selection. |
| `supportsStreaming` | No. Reported by `getInfo()` only. |
| `supportsConcurrency` | No. Reported by `getInfo()` only. |
| `latency` | No. Reported by `getInfo()` only. |

## Related pages

- [How to build resumable operations](../how-to/resumable-operations.md)
- [Scheduler](./scheduler.md)
- [Spider](./spider.md)
- [Configuration](./configuration.md)
- [Errors](./errors.md)
