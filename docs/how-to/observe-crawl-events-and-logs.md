---
title: How to observe crawl events and logs
doc-type: how-to
sources: [src/lib/Logging/SpiderEventSink.ts, src/lib/Spider/Spider.service.ts, src/index.ts, src/examples/10-custom-logging.ts]
---

# How to observe crawl events and logs

> **TL;DR:** Spider has two separate output channels. Typed progress events go to the `SpiderEventSink` service, which you replace with your own layer. Diagnostic log lines go through Effect's `Logger`, which you replace with `Logger.layer` at the **outermost** `Effect.provide`. A logger provided inside the spider's own layer does not reach the crawl.

## When you need this

Use this guide when you want to:

- show crawl progress, count pages, or store domain outcomes (events);
- send Spider's log lines to JSON, a log service or a file, or change the log level (logs);
- assert on crawl behaviour in a test.

The examples below crawl `http://127.0.0.1:4321/`, the local practice site from the [getting-started tutorial](../tutorials/getting-started.md). Replace that URL with your own.

## Subscribe to events

1. Write a function that handles every `SpiderEvent`. Switch on `_tag`. TypeScript checks that the switch covers every tag:

   ```typescript
   import { type SpiderEvent } from '@jambudipa/spider';

   const describe = (event: SpiderEvent): string => {
     switch (event._tag) {
       case 'SpiderStart':
       case 'SpiderComplete':
       case 'SpiderError':
         return `${event._tag} ${JSON.stringify(event.details ?? {})}`;
       case 'DomainStart':
         return `DomainStart ${event.domain} from ${event.startUrl}`;
       case 'DomainComplete':
         return `DomainComplete ${event.domain} reason=${event.reason} attempted=${event.pagesAttempted} cycle=${event.cycle}`;
       case 'DomainRetryScheduled':
         return `DomainRetryScheduled ${event.domain} attempt=${event.attempt}`;
       case 'PageScraped':
         return `PageScraped #${event.pageNumber} ${event.url}`;
       case 'RobotsBlocked':
         return `RobotsBlocked ${event.url} reason=${event.reason}`;
       case 'StartUrlChosen':
         return `StartUrlChosen ${event.chosen}`;
       case 'StartUrlRedirected':
         return `StartUrlRedirected ${event.from} -> ${event.to}`;
       case 'WorkerInterrupted':
         return `WorkerInterrupted ${event.workerId} ${event.url}`;
       case 'DomainStopped':
         return `DomainStopped ${event.domain} forced=${event.forced}`;
       case 'SpiderStopped':
         return `SpiderStopped ${event.reason}`;
     }
   };
   ```

2. Build a sink layer with `Layer.succeed(SpiderEventSink, { emit })`. `emit` returns an `Effect<void>` that cannot fail:

   <!-- snippet-check: context
   {
     "before": [
       "import { SpiderEvent } from '@jambudipa/spider'",
       "declare const describe: (event: SpiderEvent) => string"
     ]
   }
   -->
   ```typescript
   import { SpiderEventSink } from '@jambudipa/spider';
   import { Effect, Layer } from 'effect';

   const ConsoleEventSink = Layer.succeed(SpiderEventSink, {
     emit: (event) => Effect.sync(() => console.log(describe(event))),
   });
   ```

3. Provide your sink to `SpiderService.layer` in place of `SpiderEventSinkNoop`:

   <!-- snippet-check: context
   {
     "before": [
       "import { SpiderEventSink } from '@jambudipa/spider'",
       "declare const ConsoleEventSink: Layer.Layer<SpiderEventSink>"
     ]
   }
   -->
   ```typescript
   import { makeSpiderConfig, SpiderConfig, SpiderService } from '@jambudipa/spider';
   import { Effect, Layer, Sink } from 'effect';

   const spiderLayer = SpiderService.layer.pipe(
     Layer.provide(
       Layer.mergeAll(
         SpiderConfig.layerWith(makeSpiderConfig({ maxDepth: 1, requestDelayMs: 100, maxConcurrentWorkers: 1 })),
         ConsoleEventSink
       )
     )
   );

   const program = Effect.gen(function* () {
     const spider = yield* SpiderService;
     yield* spider.crawl('http://127.0.0.1:4321/', Sink.drain);
   });

   Effect.runPromise(program.pipe(Effect.provide(spiderLayer)));
   ```

Against the practice site, this prints:

```text
SpiderStart {"totalUrls":1,"urls":["http://127.0.0.1:4321/"],"originalCount":1,"deduplicatedCount":1}
StartUrlChosen http://127.0.0.1:4321/
DomainStart 127.0.0.1 from http://127.0.0.1:4321/
PageScraped #1 http://127.0.0.1:4321/
PageScraped #2 http://127.0.0.1:4321/about
PageScraped #3 http://127.0.0.1:4321/blog
RobotsBlocked http://127.0.0.1:4321/private/admin reason=disallowed-by-rule
DomainComplete 127.0.0.1 reason=queue_empty attempted=3 cycle=0
SpiderComplete {"totalDomains":1,"totalPages":4}
```

Keep these points in mind when you read events:

- Workers wait for `emit` to finish before they continue. A slow `emit` slows the crawl, so hand slow work, such as a network call, to a queue or a forked fiber.
- `DomainComplete.pagesScraped` and `SpiderComplete.details.totalPages` count every URL the domain accepted for crawling, including URLs that `robots.txt` then refused. Above, `totalPages` is 4 and three pages were fetched. Use `pagesAttempted` or count `PageScraped` events when you need fetched pages.
- When `maxPages` stops a domain, Spider emits `PageScraped` a second time for the last page. De-duplicate on `url` if you count pages from `PageScraped`.
- For a `RobotsBlocked` event, read `reason` before you conclude that the site disallowed you. See [How to handle robots.txt](handle-robots-txt.md).

## Route Spider's log lines

Spider writes its diagnostic messages with `Effect.logDebug`, `Effect.logInfo` and `Effect.logWarning`, and attaches structured fields with `Effect.annotateLogs`. Most records carry an `event` annotation, such as `domain_max_pages_reached` or `worker_heartbeat`, that you can filter on.

1. Build a logging layer. This one uses Effect's built-in JSON logger and keeps the `Info` level:

   ```typescript
   import { Layer, Logger, References } from 'effect';

   const loggingLayer = Layer.mergeAll(
     Logger.layer([Logger.consoleJson]),
     Layer.succeed(References.MinimumLogLevel, 'Info')
   );
   ```

2. Provide it next to the spider layer, at the outermost `Effect.provide`:

   <!-- snippet-check: context
   {
     "before": [
       "declare const loggingLayer: Layer.Layer<never>"
     ]
   }
   -->
   ```typescript
   import { makeSpiderConfig, SpiderConfig, SpiderEventSinkNoop, SpiderService } from '@jambudipa/spider';
   import { Effect, Layer, Sink } from 'effect';

   const spiderLayer = SpiderService.layer.pipe(
     Layer.provide(
       Layer.mergeAll(
         SpiderConfig.layerWith(makeSpiderConfig({ maxPages: 1, requestDelayMs: 100 })),
         SpiderEventSinkNoop
       )
     )
   );

   const program = Effect.gen(function* () {
     const spider = yield* SpiderService;
     yield* spider.crawl('http://127.0.0.1:4321/', Sink.drain);
   });

   Effect.runPromise(
     program.pipe(Effect.provide(Layer.mergeAll(spiderLayer, loggingLayer)))
   );
   ```

The crawl now logs one JSON object per line:

```text
{"message":"domain 127.0.0.1 reached max pages limit: 1","level":"INFO","timestamp":"2026-11-26T13:32:37.094Z","annotations":{"event":"domain_max_pages_reached","domain":"127.0.0.1","currentPageCount":1,"maxPages":1},"spans":{},"fiberId":"#15"}
```

Do not put `Logger.layer` or `References.MinimumLogLevel` inside the `Layer.provide(...)` of `SpiderService.layer`. A layer provided there configures only the construction of the spider. The crawl runs in your program's fiber, so it uses whatever logger that fiber has, which is Effect's default logger.

### Write your own logger

Use `Logger.make` when you need a format of your own or a destination such as pino or a file. Read the annotations from the fiber:

```typescript
import { Logger, References } from 'effect';

const lineLogger = Logger.make(({ logLevel, message, fiber, date }) => {
  const annotations = fiber.getRef(References.CurrentLogAnnotations);
  const text = Array.isArray(message) ? message.join(' ') : String(message);
  process.stdout.write(
    `${date.toISOString()} ${logLevel.toUpperCase()} ${text} ${JSON.stringify(annotations)}\n`
  );
});

const loggingLayer = Logger.layer([lineLogger]);
```

### See debug detail

Set the level to `'Debug'` to see every worker step: queue changes, robots checks, fetches and heartbeats. Expect a high volume. With `workerHeartbeatMode: 'per-attempt'` and many workers, the `worker_heartbeat` records alone can reach hundreds per second.

<!-- snippet-check: context
{
  "before": [
    "import { Layer, Logger, References } from 'effect'"
  ]
}
-->
```typescript
const debugLayer = Layer.mergeAll(
  Logger.layer([Logger.consoleJson]),
  Layer.succeed(References.MinimumLogLevel, 'Debug')
);
```

## Record events in a test

To assert on events, build the sink with `Layer.effect` and store each event in a `Ref` that the test can read:

```typescript
import {
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSink,
  SpiderService,
  type SpiderEvent,
} from '@jambudipa/spider';
import { Context, Effect, Layer, Ref, Sink } from 'effect';

class RecordedEvents extends Context.Service<RecordedEvents, Ref.Ref<ReadonlyArray<SpiderEvent>>>()(
  'app/RecordedEvents'
) {}

const RecordedEventsLive = Layer.effect(RecordedEvents, Ref.make<ReadonlyArray<SpiderEvent>>([]));

const RecordingSink = Layer.effect(
  SpiderEventSink,
  Effect.gen(function* () {
    const recorded = yield* RecordedEvents;
    return {
      emit: (event: SpiderEvent) => Ref.update(recorded, (events) => [...events, event]),
    };
  })
);

const spiderLayer = SpiderService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      SpiderConfig.layerWith(makeSpiderConfig({ maxDepth: 1, requestDelayMs: 100 })),
      RecordingSink
    )
  ),
  Layer.provideMerge(RecordedEventsLive)
);

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl('http://127.0.0.1:4321/', Sink.drain);

  const events = yield* Ref.get(yield* RecordedEvents);
  const blocked = events.filter((event) => event._tag === 'RobotsBlocked');
  console.log(`${events.length} events, ${blocked.length} robots refusals`);
});

Effect.runPromise(program.pipe(Effect.provide(spiderLayer)));
```

Against the practice site, this prints `9 events, 1 robots refusals`. `Layer.provideMerge` keeps `RecordedEvents` visible to the program after it feeds the sink.

## Related

- [Events reference](../reference/events.md): every event and its fields.
- [How to stop a crawl early](stop-a-crawl-early.md): the `WorkerInterrupted`, `DomainStopped` and `SpiderStopped` events.
- [How to retry failed domains](retry-failed-domains.md): the `DomainRetryScheduled` event and `DomainComplete.cycle`.
- [How to tune worker health](tune-worker-health.md): heartbeat and dead-worker log records.
- [Architecture](../explanation/architecture.md): why events and logs are separate channels.
