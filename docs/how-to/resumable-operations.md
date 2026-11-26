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

> **TL;DR:** Set `enableResumability: true`, pass `saveState: { key, persistence }` to
> `spider.crawl`, and after a stop call `spider.resume(key, sink, persistence)`. The crawl saves
> its start URLs as pending and marks each one done when its site finishes; `resume` crawls only
> the sites that are still pending.

## When you need this

Use this guide when a crawl over many sites can stop part-way (a deploy, a crash, a timeout) and
the next run must skip the sites that already finished.

The unit of progress is one start URL: its site counts as done when its domain crawl finishes.
Pages inside an unfinished site are crawled again on resume.

## Prerequisites

- A working crawl with `SpiderService`. See the
  [getting-started tutorial](../tutorials/getting-started.md).
- A directory that the process can write to.

## Steps

### 1. Choose a persistence

`saveState` and `resume` take a `StatePersistence`: any object with `saveState`, `loadState`
and `deleteState`. The built-in `FileStorageBackend` is one. Call its `initialize()` once to
create the directory:

```typescript
import { FileStorageBackend } from '@jambudipa/spider';

const persistence = new FileStorageBackend('./spider-state');
```

`RedisStorageBackend` and `PostgresStorageBackend` fit too, built from a client that the
application owns.

### 2. Crawl with `saveState`, and resume when state exists

```typescript
import { Effect, Layer, Option, Sink } from 'effect';
import {
  CrawlResult,
  FileStorageBackend,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
  SpiderStateKey,
  makeSpiderConfig,
} from '@jambudipa/spider';

const persistence = new FileStorageBackend('./spider-state');

const key = new SpiderStateKey({
  id: 'partner-sites-2026-11',
  timestamp: new Date('2026-11-01T00:00:00Z'),
  name: 'Partner sites',
});

const allSites = ['https://example.com/', 'https://example.org/', 'https://example.net/'];

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) console.log(`Scraped: ${result.pageData.url}`);
  })
);

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* persistence.initialize();

  const saved = yield* persistence.loadState(key);
  if (Option.isSome(saved) && saved.value.pendingRequests.length > 0) {
    // A previous run stopped part-way: crawl only the unfinished sites.
    yield* spider.resume(key, sink, persistence);
  } else if (Option.isNone(saved)) {
    yield* spider.crawl(allSites, sink, { saveState: { key, persistence } });
  }

  // Every site finished: remove the saved session.
  yield* persistence.deleteState(key);
});

const config = makeSpiderConfig({ enableResumability: true, maxPages: 50 });

Effect.runPromise(
  program.pipe(
    Effect.provide(
      SpiderService.layer.pipe(
        Layer.provide(Layer.mergeAll(SpiderConfig.layerWith(config), SpiderEventSinkNoop))
      )
    )
  )
);
```

The crawl saves a `SpiderState` before it fetches anything. Each start URL is a pending request
with the fingerprint `<url>:0`. When a site finishes, the crawl moves its fingerprint to
`visitedFingerprints`, adds one to `totalProcessed`, and saves again.

### 3. Run it again after an interruption

Run the same program. It finds the saved state, and `resume` crawls the URLs of its
`pendingRequests`. `resume` keeps saving under the same key, and keeps the visited fingerprints
and count from the first run. When the run completes, `deleteState` removes the session.

## Variations

### Sites crawled concurrently

`concurrency` lets several sites run at once. Each site is marked done when it finishes, in any
order, so a stop keeps every finished site whatever the order.

### Without `enableResumability`

`crawl` with `saveState` and `resume` both fail with `ConfigError` (field `enableResumability`)
when the flag is off.

### Failures while saving or loading

A failed save fails the crawl with `StateError` (`operation: 'save'`), so lost progress is never
silent. `resume` fails with `StateError` (`operation: 'load'`) when the load fails or no state
exists for the key.

### Use `ResumabilityService`

`ResumabilityService` adds strategies (`full-state`, `delta`, `hybrid`) on top of a backend for
code that writes its own snapshots. `crawl` and `resume` do not use it; pass the backend itself
as the persistence. See the [resumability reference](../reference/resumability.md).

## Related

- [Spider reference](../reference/spider.md) — `crawl`'s `saveState` option and `resume`.
- [Resumability reference](../reference/resumability.md) — backends and strategies.
- [Scheduler reference](../reference/scheduler.md) — `SpiderState`, `SpiderStateKey`, and
  `PriorityRequest`.
- [How to stop a crawl early](stop-a-crawl-early.md) — end a crawl cleanly before you resume.
