---
title: Scheduler reference
doc-type: reference
sources: [src/lib/Scheduler/SpiderScheduler.service.ts]
---

# Scheduler reference

> **TL;DR:** `SpiderSchedulerService` is a deduplicating request queue with optional state persistence. `SpiderStateKey`, `PriorityRequest` and `SpiderState` are the schema classes that describe a saved session. `StatePersistence` is the storage contract the scheduler writes to. `SpiderService.resume` reads state from this service when it gets no `StatePersistence` of its own.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | Values: `SpiderSchedulerService`, `SpiderStateKey`, `PriorityRequest`, `SpiderState` |
| `@jambudipa/spider` | Type: `StatePersistence` |

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`SpiderSchedulerService`](#spiderschedulerservice) | Effect service | Queues, deduplicates and persists crawl tasks. |
| [`SpiderStateKey`](#spiderstatekey) | Schema class | Identifies one crawl session. |
| [`PriorityRequest`](#priorityrequest) | Schema class | One queued task with priority, time and fingerprint. |
| [`SpiderState`](#spiderstate) | Schema class | A complete saved session. |
| [`StatePersistence`](#statepersistence) | Interface | Save, load and delete for `SpiderState`. |

## SpiderSchedulerService

An Effect service. Service key: `@jambudipa/spiderSchedulerService`.

<!-- snippet-check: skip signature shorthand: service shape written as a bare object type -->
```ts
class SpiderSchedulerService {
  static readonly layer: Layer.Layer<SpiderSchedulerService>;
}

// Service shape
{
  configurePersistence(persistence: StatePersistence, stateKey: SpiderStateKey): Effect.Effect<void>;
  clearPersistence(): Effect.Effect<void>;
  enqueue(request: CrawlTask, priority?: number): Effect.Effect<boolean, Error>;
  dequeue(): Effect.Effect<PriorityRequest, Error>;
  size(): Effect.Effect<number>;
  isEmpty(): Effect.Effect<boolean>;
  getState(): Effect.Effect<SpiderState, ConfigurationError>;
  restoreFromState(state: SpiderState): Effect.Effect<void, Error>;
  restore(persistence: StatePersistence, stateKey: SpiderStateKey): Effect.Effect<boolean, Error>;
}
```

**Requirements:** `SpiderSchedulerService.layer` requires `SpiderConfig`. Provide `SpiderConfig.layer` or `SpiderConfig.layerWith(config)` below it; the config's `normalizeUrlsForDeduplication` decides how fingerprints are built. In a `Layer.mergeAll` next to other layers, apply the config with `Layer.provideMerge` so it reaches the scheduler.

### Fingerprints and deduplication

The fingerprint of a task is `<url>:<depth>`. When `normalizeUrlsForDeduplication` is `true` (the default), the URL is normalised first:

- Repeated slashes in the path become one slash, and a trailing slash is removed. An empty path becomes `/`.
- Port 80 for `http:` and port 443 for `https:` are removed.
- Query parameters are sorted by name.
- The fragment is removed.

A URL that does not parse is used unchanged. The same URL at a different depth has a different fingerprint.

### Queue order

`dequeue` returns the task with the highest `priority` first. Tasks of equal priority leave in the order `enqueue` accepted them. `restoreFromState` sorts the restored requests the same way.

### Methods

| Method | Contract |
| --- | --- |
| `configurePersistence(persistence, stateKey)` | Stores both. After this, every accepted `enqueue` and every `dequeue` calls `persistence.saveState(stateKey, state)` with the full current state. |
| `clearPersistence()` | Removes the persistence and the state key. |
| `enqueue(request, priority = 0)` | Returns `false` and changes nothing when the fingerprint was seen before. Otherwise records the fingerprint, queues a `PriorityRequest`, persists, and returns `true`. A fingerprint stays seen after its task is dequeued. |
| `dequeue()` | Takes the next task. Waits when the queue is empty. Adds 1 to `totalProcessed`, removes the task from the pending list, and persists. |
| `size()` | Number of queued tasks. |
| `isEmpty()` | `true` when `size()` is 0. |
| `getState()` | The current `SpiderState`: pending requests, every seen fingerprint, and `totalProcessed`. |
| `restoreFromState(state)` | Empties the queue and the seen fingerprints, then loads `state`. Sets the state key to `state.key`. Does not change the persistence. |
| `restore(persistence, stateKey)` | Calls `persistence.loadState(stateKey)`. When a state exists, sets `persistence` as the persistence, calls `restoreFromState`, and returns `true`. Otherwise returns `false` and changes nothing. |

`CrawlTask` has `url: string`, `depth: number`, and optional `fromUrl`, `metadata` and `extractData`. A `PriorityRequest` keeps `url`, `depth` and `fromUrl` only.

**Failures:**

- `getState` fails with `ConfigurationError` (message `No state key configured`) when no state key was set by `configurePersistence`, `restoreFromState` or `restore`.
- `enqueue`, `dequeue`, `restoreFromState` and `restore` fail with the error of the `StatePersistence` method they call.

```ts
import { Effect, Layer, Option } from 'effect';
import {
  SpiderConfig,
  SpiderSchedulerService,
  SpiderStateKey,
  type SpiderState,
  type StatePersistence,
} from '@jambudipa/spider';

const key = new SpiderStateKey({
  id: 'docs-crawl',
  timestamp: new Date('2026-01-01T00:00:00Z'),
  name: 'Docs crawl',
});

const saved = new Map<string, SpiderState>();
const memoryPersistence: StatePersistence = {
  saveState: (k, state) => Effect.sync(() => void saved.set(k.id, state)),
  loadState: (k) => Effect.sync(() => Option.fromNullishOr(saved.get(k.id))),
  deleteState: (k) => Effect.sync(() => void saved.delete(k.id)),
};

const schedulerLayer = SpiderSchedulerService.layer.pipe(Layer.provide(SpiderConfig.layer));

export const program = Effect.gen(function* () {
  const scheduler = yield* SpiderSchedulerService;
  yield* scheduler.configurePersistence(memoryPersistence, key);

  const added = yield* scheduler.enqueue({ url: 'https://example.com/', depth: 0 }); // true
  const duplicate = yield* scheduler.enqueue({ url: 'https://example.com', depth: 0 }); // false
  const next = yield* scheduler.dequeue(); // next.fingerprint === 'https://example.com/:0'
  const state = yield* scheduler.getState(); // state.totalProcessed === 1
  return { added, duplicate, url: next.request.url, processed: state.totalProcessed };
}).pipe(Effect.provide(schedulerLayer));

export const resume = Effect.gen(function* () {
  const scheduler = yield* SpiderSchedulerService;
  const restored = yield* scheduler.restore(memoryPersistence, key);
  return restored ? yield* scheduler.size() : 0;
}).pipe(Effect.provide(schedulerLayer));
```

## SpiderStateKey

A `Schema.Class` that identifies a session. `new SpiderStateKey({...})` validates the fields.

<!-- snippet-check: context
{
  "before": [
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class SpiderStateKey {
  readonly id: string;
  readonly timestamp: Date;
  readonly name: string;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `id` | `string` | Unique session identifier. Storage backends key on it. |
| `timestamp` | `Date` | When the session was created. |
| `name` | `string` | Human-readable name. |

```ts
import { SpiderStateKey } from '@jambudipa/spider';

const key = new SpiderStateKey({ id: 'docs-crawl', timestamp: new Date(), name: 'Docs crawl' });
```

## PriorityRequest

A `Schema.Class` for one queued task. The scheduler creates these in `enqueue`.

<!-- snippet-check: context
{
  "before": [
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class PriorityRequest {
  readonly request: {
    readonly url: string;
    readonly depth: number;
    readonly fromUrl?: string;
  };
  readonly priority: number;
  readonly timestamp: Date;
  readonly fingerprint: string;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `request` | `{ url; depth; fromUrl? }` | The task. |
| `priority` | `number` | The value given to `enqueue`. Used to sort on restore. |
| `timestamp` | `Date` | When the scheduler created the request. |
| `fingerprint` | `string` | `<normalised url>:<depth>`. Deltas refer to requests by it. |

```ts
import { PriorityRequest } from '@jambudipa/spider';

const request = new PriorityRequest({
  request: { url: 'https://example.com/', depth: 0 },
  priority: 0,
  timestamp: new Date(),
  fingerprint: 'https://example.com/:0',
});
```

## SpiderState

A `Schema.Class` that holds a complete session.

<!-- snippet-check: context
{
  "before": [
    "import { PriorityRequest, SpiderStateKey } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class SpiderState {
  readonly key: SpiderStateKey;
  readonly pendingRequests: ReadonlyArray<PriorityRequest>;
  readonly visitedFingerprints: ReadonlyArray<string>;
  readonly totalProcessed: number;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `key` | `SpiderStateKey` | The session. |
| `pendingRequests` | `ReadonlyArray<PriorityRequest>` | Tasks not yet dequeued. |
| `visitedFingerprints` | `ReadonlyArray<string>` | Every fingerprint the scheduler has accepted, including pending ones. |
| `totalProcessed` | `number` | Count of `dequeue` calls. |

The same class is the state type of the resumability backends; see [Resumability](./resumability.md).

```ts
import { SpiderState, SpiderStateKey } from '@jambudipa/spider';

declare const key: SpiderStateKey;
const empty = new SpiderState({ key, pendingRequests: [], visitedFingerprints: [], totalProcessed: 0 });
```

## StatePersistence

The storage contract that `configurePersistence` and `restore` accept. `SpiderService.crawl` takes one in its `saveState` option, and `SpiderService.resume` as its third argument.

<!-- snippet-check: context
{
  "before": [
    "import { SpiderState, SpiderStateKey } from '@jambudipa/spider'",
    "import { Effect, Option } from 'effect'"
  ]
}
-->
```ts
interface StatePersistence {
  saveState: (key: SpiderStateKey, state: SpiderState) => Effect.Effect<void, Error>;
  loadState: (key: SpiderStateKey) => Effect.Effect<Option.Option<SpiderState>, Error>;
  deleteState: (key: SpiderStateKey) => Effect.Effect<void, Error>;
}
```

| Member | Contract |
| --- | --- |
| `saveState` | Replace the saved state for `key`. |
| `loadState` | `Option.none()` when nothing is saved for `key`. |
| `deleteState` | Remove the saved state for `key`. The scheduler does not call it. |

A resumability `StorageBackend` is a different contract; it uses `ResumabilityError` and its state methods are optional. See [Resumability](./resumability.md).

## Related pages

- [How to build resumable operations](../how-to/resumable-operations.md)
- [Resumability](./resumability.md)
- [Spider](./spider.md)
- [URL deduplication](./url-deduplication.md)
- [Configuration](./configuration.md)
