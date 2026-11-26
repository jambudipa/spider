---
title: How to bound the result channel (backpressure)
doc-type: how-to
sources:
  - src/lib/Config/SpiderConfig.service.ts
  - src/lib/Spider/Spider.service.ts
---

# How to bound the result channel (backpressure)

> **TL;DR:** Set `resultChannelCapacity` to a positive integer in `makeSpiderConfig` when your
> sink does slow I/O. Workers then suspend when the channel is full, so heap use stays roughly
> flat instead of growing with every buffered page. Start near
> `2 × concurrency × maxConcurrentWorkers` and tune from there.

## When you need this

Every worker offers its `CrawlResult` values to one shared channel, and one fiber drains that
channel into your sink. By default the channel is unbounded. When the sink is slower than the
fetch rate, results pile up in memory, and each buffered `CrawlResultOk` keeps its full HTML
body.

Bound the channel when one of these is true:

- The sink does real I/O: database inserts, HTTP calls, file writes, or CPU-heavy parsing.
- The crawl runs for thousands of pages or more.
- Pages are large (bodies of several megabytes).
- You have seen heap growth or out-of-memory failures during long crawls.

Keep the default `'unbounded'` when the sink is trivial (console output, in-memory
accumulation, `Sink.drain`), the crawl is short, or you are measuring raw fetch throughput.

## Prerequisites

- A working crawl with `SpiderService`. See the
  [getting-started tutorial](../tutorials/getting-started.md).

## Steps

1. Choose a capacity. Start at `2 × concurrency × maxConcurrentWorkers`. With the defaults
   (`concurrency: 4`, `maxConcurrentWorkers: 5`), that is 40; a value of 50 to 100 is a
   reasonable start for a sink with real I/O.
2. Set `resultChannelCapacity` in the configuration and provide it to `SpiderService`:

   ```typescript
   import { Effect, Layer, Sink } from 'effect';
   import {
     type CrawlResult,
     SpiderConfig,
     SpiderEventSinkNoop,
     SpiderService,
     makeSpiderConfig,
   } from '@jambudipa/spider';

   // Replace with your own slow I/O, such as a database upsert.
   declare const writeToDatabase: (result: CrawlResult) => Effect.Effect<void>;

   const config = makeSpiderConfig({
     concurrency: 4,
     maxConcurrentWorkers: 5,
     resultChannelCapacity: 50,
   });

   const slowSink = Sink.forEach((result: CrawlResult) => writeToDatabase(result));

   const program = Effect.gen(function* () {
     const spider = yield* SpiderService;
     yield* spider.crawl(['https://example.com'], slowSink);
   }).pipe(
     Effect.provide(
       SpiderService.layer.pipe(
         Layer.provide(
           Layer.mergeAll(SpiderConfig.layerWith(config), SpiderEventSinkNoop)
         )
       )
     )
   );

   Effect.runPromise(program);
   ```

   No change to the sink or the `crawl` call is needed. When the channel is full, a worker
   suspends on its next offer until the sink takes an item.

3. Tune the value under real load:
   - If profiles show workers idle for long periods, raise the capacity.
   - If the heap still grows, lower it.

## Variations

### Unbounded inter-domain concurrency

With `concurrency: 'unbounded'` and a small capacity, memory moves from buffered results to
suspended worker fibers, and the number of suspended fibers is itself unbounded. Use a finite
`concurrency` when you set a numeric `resultChannelCapacity`.

### Invalid values

`makeSpiderConfig` throws a `ConfigError` synchronously unless the value is `'unbounded'` or an
integer from 1 to 1,000,000. An explicit `null` or `undefined` also throws. Build the
configuration before the Effect program runs, and catch the error there if the value comes from
user input:

```typescript
import { ConfigError, makeSpiderConfig } from '@jambudipa/spider';

try {
  makeSpiderConfig({ resultChannelCapacity: 0 });
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
  }
}
```

The bounded channel never drops or replaces results; a full channel only makes workers wait.

## Related

- [Configuration reference](../reference/configuration.md) — `resultChannelCapacity`,
  `concurrency`, and `maxConcurrentWorkers`.
- [Spider reference](../reference/spider.md) — `crawl` and `CrawlResult`.
- [Errors reference](../reference/errors.md) — `ConfigError`.
- [Architecture](../explanation/architecture.md) — how workers, the result channel, and the
  sink fit together.
