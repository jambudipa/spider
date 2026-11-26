---
title: How to stop a crawl early
doc-type: how-to
sources: [src/lib/Config/SpiderConfig.service.ts, src/lib/Spider/Spider.service.ts, src/lib/Logging/SpiderEventSink.ts]
---

# How to stop a crawl early

> **TL;DR:** Set `stopMode: 'interrupt'` so a stop cancels in-flight fetches instead
> of waiting for their retries. Pass a `Deferred<void>` as `externalStopSignal` to
> `crawl()` and resolve it to abort the crawl. Watch `WorkerInterrupted`,
> `DomainStopped` and `SpiderStopped` events to see the shutdown.

## When you need this

By default (`stopMode: 'drain'`) a stop condition such as `maxPages` lets every
in-flight fetch finish its whole retry schedule. With a long retry policy, one stuck
URL can keep a worker busy for minutes after the crawl has enough pages. Use this
guide when you need the crawl to end promptly, or when your own code must abort a
running crawl, for example on a user request, a deadline, or a process signal.

## Prerequisites

- A working crawl with `SpiderService`, `SpiderConfig` and a `SpiderEventSink`
  layer. See [Getting started](../tutorials/getting-started.md).

## Steps

### 1. Switch to interrupt mode

```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

export const config = makeSpiderConfig({
  maxPages: 50,
  stopMode: { kind: 'interrupt', gracePeriodMs: 3000 },
});
```

`stopMode` takes one of three forms:

| Value                                    | Behaviour                                                             |
| ---------------------------------------- | --------------------------------------------------------------------- |
| `'drain'` (default)                      | In-flight tasks finish normally.                                      |
| `'interrupt'`                            | In-flight fetches are cancelled; the grace period is 5 000 ms.        |
| `{ kind: 'interrupt', gracePeriodMs }`   | As `'interrupt'`, with your own grace period. Omitted means 5 000 ms. |

In interrupt mode, a domain stops when it reaches `maxPages` or when the external
signal resolves. The spider then interrupts that domain's workers and waits
`gracePeriodMs` for them to exit.

### 2. Pass an external stop signal

Create a `Deferred<void>`, pass it to `crawl()` in the options argument, and fork the
crawl so that other code can resolve the signal:

```typescript
import { CrawlResult, SpiderService } from '@jambudipa/spider';
import { Deferred, Effect, Fiber, Sink } from 'effect';

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) console.log(result.pageData.url);
  })
);

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  const stopSignal = yield* Deferred.make<void>();

  const crawlFiber = yield* Effect.forkChild(
    spider.crawl('https://example.com', sink, { externalStopSignal: stopSignal })
  );

  // Abort after 30 seconds. Replace this with your own trigger.
  yield* Effect.sleep('30 seconds');
  yield* Deferred.succeed(stopSignal, undefined);

  yield* Fiber.join(crawlFiber);
});
```

The spider ignores `externalStopSignal` unless `stopMode` is an interrupt form. In
interrupt mode, the signal also cuts short start-URL probing, so a slow probe does not
delay the abort.

### 3. Observe the shutdown

Provide an event sink that handles the stop events:

<!-- snippet-check: context
{
  "before": [
    "declare const program: Effect.Effect<void, never, SpiderService>",
    "import { makeSpiderConfig } from '@jambudipa/spider'",
    "declare const config: ReturnType<typeof makeSpiderConfig>"
  ]
}
-->
```typescript
import { SpiderConfig, SpiderEventSink, SpiderService } from '@jambudipa/spider';
import { Effect, Layer } from 'effect';

const StopEventsSink = Layer.succeed(SpiderEventSink, {
  emit: (event) =>
    Effect.sync(() => {
      switch (event._tag) {
        case 'WorkerInterrupted':
          console.log(`worker ${event.workerId} stopped on ${event.url} (${event.reason})`);
          break;
        case 'DomainStopped':
          console.log(`${event.domain} stopped: ${event.reason}, forced=${event.forced}`);
          break;
        case 'SpiderStopped':
          console.log(`crawl aborted after ${event.wallclockMs}ms`);
          break;
        case 'DomainComplete':
          console.log(`${event.domain} complete: ${event.reason}`);
          break;
      }
    }),
});

Effect.runPromise(
  program.pipe(
    Effect.provide(
      SpiderService.layer.pipe(
        Layer.provide(Layer.mergeAll(SpiderConfig.layerWith(config), StopEventsSink))
      )
    )
  )
);
```

What each event tells you:

| Event               | When                                                    | Fields                                                    |
| ------------------- | ------------------------------------------------------- | --------------------------------------------------------- |
| `WorkerInterrupted` | Once for each interrupted worker fiber.                 | `workerId`, `domain`, `url` (the task in flight), `reason` |
| `DomainStopped`     | Once for each domain that stopped early.                | `domain`, `reason`, `gracefulMs`, `forced`                |
| `SpiderStopped`     | Once, when the external signal resolves.                | `reason`, `totalDomains`, `totalPages`, `wallclockMs`     |

The `reason` on `WorkerInterrupted` and `DomainStopped` is `'external_abort'` or
`'max_pages'`, depending on what fired the stop. `SpiderStopped.reason` is
`'external_abort'`. `SpiderStopped.totalPages` counts the pages fetched when the signal
resolved; pages that were still in flight then are not in it.

`DomainComplete` carries one of two stop reasons in interrupt mode:

- `'interrupted'`: the workers exited within the grace period. `DomainStopped.forced`
  is `false`. This is also the reason when `maxPages` fired the stop, so read
  `DomainStopped.reason` to tell the two causes apart.
- `'interrupt_grace_exceeded'`: the grace period ended first and the spider
  completed the domain itself. `DomainStopped.forced` is `true`.

## Variations

### Stop on `maxPages` only

Leave out `externalStopSignal`. With `stopMode: 'interrupt'`, reaching `maxPages`
still cancels the other workers' in-flight fetches for that domain.

### Stop from a process signal

Create the `Deferred` outside the program, so that a non-Effect callback can resolve
it. Pass the same `stopSignal` to `crawl()`:

```typescript
import { Deferred, Effect } from 'effect';

const stopSignal = Effect.runSync(Deferred.make<void>());

process.once('SIGINT', () => {
  Effect.runFork(Deferred.succeed(stopSignal, undefined));
});
```

### Choose the grace period

A short grace period ends the crawl sooner. A longer one gives adapters time to
release sockets and gives the sink time to drain results. A domain that runs past the
grace period gets `interrupt_grace_exceeded`.

## Related

- [Configuration reference](../reference/configuration.md): `stopMode` and `maxPages`.
- [Events reference](../reference/events.md): every event and its fields.
- [Spider reference](../reference/spider.md): `crawl()` and its options.
- [About the retry layers](../explanation/retry-layers.md): the trade-off between
  draining and interrupting.
