---
title: How to save and resume crawl progress
doc-type: how-to
sources:
  - src/lib/Resumability/
  - src/lib/Scheduler/SpiderScheduler.service.ts
  - src/lib/Spider/Spider.service.ts
  - src/examples/07-resumability-demo.ts
---

# How to save and resume crawl progress

> **TL;DR:** Configure `ResumabilityService` with a `full-state` strategy and a storage backend.
> Save a `SpiderState` snapshot after each unit of work, and on restart restore it and crawl only
> the pending requests. `spider.crawl` does not save state for you, and `spider.resume` does not
> crawl a saved state's pending requests, so the application drives both steps.

## When you need this

Use this guide when a crawl over many sites can stop part-way (a deploy, a crash, a timeout) and
the next run must skip the sites that already finished.

The unit of work in this guide is one site: one `spider.crawl` call per start URL. A site counts
as done when its `crawl` call returns.

## Prerequisites

- A working crawl with `SpiderService`. See the
  [getting-started tutorial](../tutorials/getting-started.md).
- A directory that the process can write to.

> **Caution:** In this version, the built-in `FileStorageBackend` (which
> `ResumabilityConfigs.file` creates) writes state that it cannot read back: `restore` fails
> with a `PersistenceError` and `listSessions` returns an empty list. Use a backend that
> round-trips the state, such as the one in step 1.

## Steps

### 1. Provide a storage backend

A backend implements `StorageBackend`. The `full-state` strategy needs only `saveState`,
`loadState`, and `deleteState`; `listSessions` is optional. This backend writes one JSON file for
each session and uses a JSON codec so the `Date` fields survive the round trip.

Save it as `json-file-backend.ts`:

```typescript
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option, Schema } from 'effect';
import {
  ResumabilityError,
  SpiderState,
  SpiderStateKey,
  type StorageBackend,
} from '@jambudipa/spider';

// A JSON codec that turns the `Date` fields into ISO strings and back.
const StateJson = Schema.fromJsonString(Schema.toCodecJson(SpiderState));

const fail = (operation: string) => (cause: unknown) =>
  new ResumabilityError({ message: `${operation} failed`, cause, operation });

export const jsonFileBackend = (dir: string): StorageBackend => {
  const file = (key: SpiderStateKey) => join(dir, `${encodeURIComponent(key.id)}.json`);
  return {
    name: 'JsonFileBackend',
    capabilities: {
      supportsDelta: false,
      supportsSnapshot: false,
      supportsStreaming: false,
      supportsConcurrency: false,
      latency: 'low',
    },
    initialize: () =>
      Effect.tryPromise({ try: () => mkdir(dir, { recursive: true }), catch: fail('initialize') }).pipe(
        Effect.asVoid
      ),
    cleanup: () => Effect.void,
    saveState: (key, state) =>
      Effect.gen(function* () {
        const json = yield* Schema.encodeEffect(StateJson)(state).pipe(Effect.mapError(fail('saveState')));
        yield* Effect.tryPromise({ try: () => writeFile(file(key), json), catch: fail('saveState') });
      }),
    loadState: (key) =>
      Effect.gen(function* () {
        const text = yield* Effect.tryPromise({
          try: () => readFile(file(key), 'utf8').catch((e: NodeJS.ErrnoException) => {
            if (e.code === 'ENOENT') return undefined;
            throw e;
          }),
          catch: fail('loadState'),
        });
        if (text === undefined) return Option.none<SpiderState>();
        const state = yield* Schema.decodeEffect(StateJson)(text).pipe(Effect.mapError(fail('loadState')));
        return Option.some(state);
      }),
    deleteState: (key) =>
      Effect.tryPromise({ try: () => rm(file(key), { force: true }), catch: fail('deleteState') }),
    listSessions: () =>
      Effect.gen(function* () {
        const names = yield* Effect.tryPromise({ try: () => readdir(dir), catch: fail('listSessions') });
        const keys: SpiderStateKey[] = [];
        for (const name of names.filter((n) => n.endsWith('.json'))) {
          const text = yield* Effect.tryPromise({ try: () => readFile(join(dir, name), 'utf8'), catch: fail('listSessions') });
          const state = yield* Schema.decodeEffect(StateJson)(text).pipe(Effect.mapError(fail('listSessions')));
          keys.push(state.key);
        }
        return keys;
      }),
  };
};
```

`ResumabilityError` is the public name of the resumability `PersistenceError`.

### 2. Save a snapshot after each site and resume from it

The program below restores the saved state when a session exists. Otherwise it starts from the
full site list. After each site, it saves the remaining sites as the `pendingRequests` of a
`SpiderState`. When every site is done, it deletes the session.

```typescript
import { Effect, Layer, Option, Sink } from 'effect';
import {
  CrawlResult,
  PriorityRequest,
  ResumabilityService,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
  SpiderState,
  SpiderStateKey,
  StateDelta,
  createStateOperation,
  makeSpiderConfig,
} from '@jambudipa/spider';
import { jsonFileBackend } from './json-file-backend.js';

const sessionKey = new SpiderStateKey({
  id: 'partner-sites-2026-11',
  timestamp: new Date('2026-11-01T00:00:00Z'),
  name: 'Partner sites',
});

const allSites = [
  'https://example.com/',
  'https://example.org/',
  'https://example.net/',
];

// Builds one complete snapshot of the sites that still need a crawl.
const snapshot = (pending: ReadonlyArray<string>, done: ReadonlyArray<string>) =>
  createStateOperation(
    new StateDelta({
      stateKey: sessionKey.id,
      sequence: done.length,
      timestamp: new Date(),
      operation: { type: 'mark_visited', fingerprint: done[done.length - 1] ?? '' },
    }),
    new SpiderState({
      key: sessionKey,
      pendingRequests: pending.map(
        (url) =>
          new PriorityRequest({
            request: { url, depth: 0 },
            priority: 0,
            timestamp: new Date(),
            fingerprint: url,
          })
      ),
      visitedFingerprints: [...done],
      totalProcessed: done.length,
    }),
    true
  );

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) console.log(`Scraped: ${result.pageData.url}`);
  })
);

const crawlWithCheckpoints = Effect.gen(function* () {
  const resumability = yield* ResumabilityService;
  const spider = yield* SpiderService;

  // Start from the saved state when one exists; otherwise start from the full list.
  const sessions = yield* resumability.listSessions();
  const saved = sessions.some((key) => key.id === sessionKey.id)
    ? yield* resumability.restore(sessionKey)
    : Option.none<SpiderState>();

  const pending = Option.match(saved, {
    onNone: () => [...allSites],
    onSome: (state) => state.pendingRequests.map((r) => r.request.url),
  });
  const done = Option.match(saved, {
    onNone: (): string[] => [],
    onSome: (state) => [...state.visitedFingerprints],
  });

  while (pending.length > 0) {
    const site = pending[0];
    yield* spider.crawl(site, sink);
    pending.shift();
    done.push(site);
    yield* resumability.persistOperation(snapshot(pending, done));
  }

  // Every site finished: remove the saved session.
  yield* resumability.cleanup(sessionKey);
});

const config = makeSpiderConfig({ maxPages: 50, requestDelayMs: 1_000 });

const runtimeLayer = Layer.mergeAll(
  SpiderService.layer.pipe(
    Layer.provide(
      Layer.mergeAll(SpiderConfig.layerWith(config), SpiderEventSinkNoop)
    )
  ),
  Layer.effect(
    ResumabilityService,
    ResumabilityService.fromConfig({
      strategy: 'full-state',
      backend: jsonFileBackend('./spider-state'),
    })
  )
);

Effect.runPromise(crawlWithCheckpoints.pipe(Effect.provide(runtimeLayer)));
```

`persistOperation` takes a `StateOperation`. Build one with `createStateOperation(delta, state,
shouldSnapshot)`. The `full-state` strategy writes only `resultingState`; it does not use the
delta.

The program checks `listSessions` before `restore`, so a first run with no saved state starts
cleanly.

### 3. Run it again after an interruption

Run the same program. It restores the snapshot, skips the sites in `visitedFingerprints`, and
crawls only the sites in `pendingRequests`. If the run completes, `cleanup` removes the session,
and the next run starts from the full list.

## Variations

### List saved sessions

The backend must implement `listSessions`. If it does not, the call fails with a
`PersistenceError`.

```typescript
import { Effect } from 'effect';
import { ResumabilityService } from '@jambudipa/spider';

const listSessions = Effect.gen(function* () {
  const resumability = yield* ResumabilityService;
  const sessions = yield* resumability.listSessions();
  for (const key of sessions) {
    console.log(`${key.id} (${key.name}) from ${key.timestamp.toISOString()}`);
  }
});
```

### Choose a different strategy

`ResumabilityConfig.strategy` accepts `'full-state'`, `'delta'`, `'hybrid'`, or `'auto'`. The
`delta` and `hybrid` strategies need a backend that implements the delta methods (`saveDelta`,
`loadDeltas`, and, for `hybrid`, the snapshot methods), and they rebuild state by replaying
deltas. `'auto'` selects `hybrid`, `delta`, or `full-state` from the backend's `capabilities`.
Call `resumability.getInfo()` to see the selected strategy. See the
[resumability reference](../reference/resumability.md) for each strategy and backend.

### Use Redis or PostgreSQL

`ResumabilityConfigs.redis(client)` and `ResumabilityConfigs.postgres(client)` build a
configuration from a client that the application owns. Both default to the `hybrid` strategy.
Test the restore path against the backend before you depend on it.

### Crawl several sites concurrently

The program crawls one site at a time so that each checkpoint marks a finished site. If you pass
several start URLs to one `crawl` call, the call returns only when every site is done, so a
checkpoint can only record the whole batch.

### Why not `spider.resume`?

`spider.resume(stateKey, sink)` fails with a `ConfigError` unless `enableResumability: true` is
set, and it needs `SpiderSchedulerService` in the context. In this version it reads the
scheduler's in-memory state rather than the backend, and it does not crawl the
`pendingRequests` of a `SpiderState`. Call `spider.crawl` with the restored URLs, as in step 2.

## Related

- [Resumability reference](../reference/resumability.md) — `ResumabilityService`,
  `StorageBackend`, strategies, and backends.
- [Scheduler reference](../reference/scheduler.md) — `SpiderState`, `SpiderStateKey`, and
  `PriorityRequest`.
- [Spider reference](../reference/spider.md) — `crawl` and `resume`.
- [How to stop a crawl early](stop-a-crawl-early.md) — end a crawl cleanly before you save.
