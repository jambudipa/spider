---
title: Events
doc-type: reference
sources: [src/lib/Logging/SpiderEventSink.ts, src/lib/Spider/Spider.service.ts]
---

# Events

> **TL;DR:** The spider emits typed lifecycle and progress events to the `SpiderEventSink`
> service. `SpiderEventSinkNoop` discards them; provide your own layer to receive them. Every
> event is a tagged class, and `SpiderEvent` is their union, so a `switch` on `event._tag` is
> exhaustive. This page lists the sink, the union, and the fields of each event.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `SpiderEventSink`, `SpiderEventSinkNoop`, and the event classes `SpiderStartEvent`, `SpiderCompleteEvent`, `SpiderErrorEvent`, `SpiderStoppedEvent`, `DomainStartEvent`, `DomainCompleteEvent`, `DomainRetryScheduledEvent`, `DomainStoppedEvent`, `PageScrapedEvent`, `RobotsBlockedEvent`, `StartUrlChosenEvent`, `StartUrlRedirectedEvent`, `WorkerInterruptedEvent` |
| `@jambudipa/spider` (type-only) | `SpiderEvent`, `SpiderEventSinkService` |

## Summary

| Event class | `_tag` | Emitted |
| --- | --- | --- |
| [`SpiderStartEvent`](#spiderstartevent) | `'SpiderStart'` | When `crawl` or `resume` starts |
| [`StartUrlChosenEvent`](#starturlchosenevent) | `'StartUrlChosen'` | Once for each start entry, after probing |
| [`DomainStartEvent`](#domainstartevent) | `'DomainStart'` | When a domain's crawl starts, in each pass |
| [`StartUrlRedirectedEvent`](#starturlredirectedevent) | `'StartUrlRedirected'` | When a start URL redirects to another host and the option allows it |
| [`RobotsBlockedEvent`](#robotsblockedevent) | `'RobotsBlocked'` | When `robots.txt` refuses a URL |
| [`PageScrapedEvent`](#pagescrapedevent) | `'PageScraped'` | For each page scraped |
| [`WorkerInterruptedEvent`](#workerinterruptedevent) | `'WorkerInterrupted'` | For each worker fibre interrupted by a stop signal |
| [`DomainStoppedEvent`](#domainstoppedevent) | `'DomainStopped'` | When interrupt mode stops a domain |
| [`DomainCompleteEvent`](#domaincompleteevent) | `'DomainComplete'` | Once for each domain in each pass |
| [`DomainRetryScheduledEvent`](#domainretryscheduledevent) | `'DomainRetryScheduled'` | For each domain chosen for a retry pass |
| [`SpiderStoppedEvent`](#spiderstoppedevent) | `'SpiderStopped'` | When an external stop signal resolves in interrupt mode |
| [`SpiderCompleteEvent`](#spidercompleteevent) | `'SpiderComplete'` | When `crawl` or `resume` finishes |
| [`SpiderErrorEvent`](#spidererrorevent) | `'SpiderError'` | A worker fiber died with a defect |

Every event class extends `Data.TaggedClass`, so instances have structural equality and a
read-only `_tag`. Construct one with `new EventClass({ ...fields })`.

## SpiderEventSink

The service tag for the event sink. Its key is `'@jambudipa/spider/SpiderEventSink'`, and
its service shape is [`SpiderEventSinkService`](#spidereventsinkservice). `SpiderService`
requires it.

<!-- snippet-check: skip signature shorthand: abbreviated Context.Service header without the service key -->
```ts
class SpiderEventSink extends Context.Service<SpiderEventSink, SpiderEventSinkService>() {}
```

**Requirements:** provide a layer for this tag to every program that uses `SpiderService`.
Use `SpiderEventSinkNoop` when you do not need the events.

```ts
import { SpiderConfig, SpiderEventSink, SpiderService } from '@jambudipa/spider'
import { Effect, Layer } from 'effect'

const LoggingSink = Layer.succeed(SpiderEventSink, {
  emit: (event) =>
    Effect.sync(() => {
      switch (event._tag) {
        case 'PageScraped':
          console.log(`page ${event.pageNumber}: ${event.url}`)
          break
        case 'DomainComplete':
          console.log(`${event.domain} finished (${event.reason}), cycle ${event.cycle}`)
          break
        default:
          break
      }
    }),
})

const SpiderLive = SpiderService.layer.pipe(
  Layer.provide(Layer.mergeAll(SpiderConfig.layer, LoggingSink)),
)
```

## SpiderEventSinkService

The service shape of `SpiderEventSink`.

<!-- snippet-check: context
{
  "before": [
    "import { SpiderEvent } from '@jambudipa/spider'",
    "import { Effect } from 'effect'"
  ]
}
-->
```ts
interface SpiderEventSinkService {
  readonly emit: (event: SpiderEvent) => Effect.Effect<void>
}
```

| Member | Contract |
| --- | --- |
| `emit(event)` | Receives one event. The returned `Effect` cannot fail and has no requirements. The spider waits for it, so a slow `emit` slows the fibre that emits. |

## SpiderEventSinkNoop

A layer that provides a sink whose `emit` discards every event.

<!-- snippet-check: context
{
  "before": [
    "import { SpiderEventSink } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const SpiderEventSinkNoop: Layer.Layer<SpiderEventSink>
```

```ts
import { SpiderConfig, SpiderEventSinkNoop, SpiderService } from '@jambudipa/spider'
import { Layer } from 'effect'

const SpiderLive = SpiderService.layer.pipe(
  Layer.provide(Layer.mergeAll(SpiderConfig.layer, SpiderEventSinkNoop)),
)
```

## SpiderEvent

The union of every event that the sink can receive.

<!-- snippet-check: context
{
  "before": [
    "import { DomainCompleteEvent, DomainRetryScheduledEvent, DomainStartEvent, DomainStoppedEvent, PageScrapedEvent, RobotsBlockedEvent, SpiderCompleteEvent, SpiderErrorEvent, SpiderStartEvent, SpiderStoppedEvent, StartUrlChosenEvent, StartUrlRedirectedEvent, WorkerInterruptedEvent } from '@jambudipa/spider'"
  ]
}
-->
```ts
type SpiderEvent =
  | SpiderStartEvent
  | SpiderCompleteEvent
  | SpiderErrorEvent
  | DomainStartEvent
  | DomainCompleteEvent
  | DomainRetryScheduledEvent
  | PageScrapedEvent
  | RobotsBlockedEvent
  | StartUrlChosenEvent
  | StartUrlRedirectedEvent
  | WorkerInterruptedEvent
  | DomainStoppedEvent
  | SpiderStoppedEvent
```

Diagnostic messages are not events. They go through the Effect `Logger`; see
[how to observe crawl events and logs](../how-to/observe-crawl-events-and-logs.md).

## SpiderStartEvent

The spider started a crawl or a resume.

| Field | Type | Contract |
| --- | --- | --- |
| `details` | `Record<string, unknown>` (optional) | Free-form context. See below. |

| Emitted by | `details` keys |
| --- | --- |
| `crawl` | `totalUrls`, `urls`, `originalCount`, `deduplicatedCount` |
| `resume`, at start | `sessionId`, `timestamp` |
| `resume`, after the state loads | `sessionId`, `pendingUrls`, `timestamp` |

A `resume` that restores URLs calls `crawl`, which emits its own `SpiderStartEvent` too.

## SpiderCompleteEvent

The spider finished a crawl or a resume.

| Field | Type | Contract |
| --- | --- | --- |
| `details` | `Record<string, unknown>` (optional) | Free-form context. See below. |

| Emitted by | `details` keys |
| --- | --- |
| `crawl` | `totalDomains` (start entries, counted once across retry passes), `totalPages` (pages scraped, summed across passes) |
| `resume` | `sessionId`, `urlsProcessed`, `timestamp` |

## SpiderErrorEvent

A worker fiber ended with a cause that is not an interruption, for example a defect thrown by
your `SpiderEventSink` or by the extraction code. The worker stops; the other workers of the
domain continue, and the domain still emits `DomainCompleteEvent`. The crawl emits one event
for each dead worker. Fetch failures, including a defect inside the `HttpAdapter`, do not
emit it: they reach the sink as `CrawlResultError` values.

| Field | Type | Contract |
| --- | --- | --- |
| `details` | `Record<string, unknown>` (optional) | `domain`: the domain the worker crawled. `cause`: the pretty-printed cause. |

## SpiderStoppedEvent

An `externalStopSignal` passed to `crawl` resolved while `stopMode` is interrupt. It is
emitted once, when the signal resolves.

| Field | Type | Contract |
| --- | --- | --- |
| `reason` | `string` | `'external_abort'`. |
| `totalDomains` | `number` | Start URLs in the crawl, after deduplication. |
| `totalPages` | `number` | Pages fetched successfully across all domains when the abort fired. Pages still in flight are not counted. |
| `wallclockMs` | `number` | Milliseconds from the crawl start to the signal. |

## StartUrlChosenEvent

The spider chose the start URL for one start entry. It is emitted once for each entry after
the probing phase, whether or not the entry has fallbacks.

| Field | Type | Contract |
| --- | --- | --- |
| `domain` | `string` | Hostname of `chosen`, or `'invalid-url'` when `chosen` does not parse. |
| `attempted` | `ReadonlyArray<string>` | The primary URL, then each fallback URL, in order. |
| `chosen` | `string` | The first candidate that responded. When none responded, the primary URL; the crawl then reports a `CrawlResultError`. |

## StartUrlRedirectedEvent

A start URL's response came from a different hostname. It is emitted only when
`crossDomainRedirects.enabled` is `true`. After it, the crawl follows links on the new host.

| Field | Type | Contract |
| --- | --- | --- |
| `domain` | `string` | Hostname of the start URL before the redirect. |
| `from` | `string` | The start URL you supplied. |
| `to` | `string` | The final URL after redirects. |
| `chain` | `ReadonlyArray<string>` | `[from, to]`. When a fallback URL won the probe, `[from, probedUrl, to]`. Intermediate redirect hops are not included. |

## DomainStartEvent

A domain's crawl started. With `domainRetry`, it is emitted again at the start of each
retry pass for that domain.

| Field | Type | Contract |
| --- | --- | --- |
| `domain` | `string` | Hostname of the start URL. |
| `startUrl` | `string` | The start URL of this pass. |

## PageScrapedEvent

The spider scraped one page.

| Field | Type | Contract |
| --- | --- | --- |
| `url` | `string` | The page URL. |
| `domain` | `string` | The domain being crawled. |
| `pageNumber` | `number` | The domain's URL count when the page was scraped. It increases within a domain and pass. |

Each fetched page emits exactly one `PageScrapedEvent`, also when `maxPages` stops the domain.

## RobotsBlockedEvent

The spider refused a URL before any fetch, because of `robots.txt`.

| Field | Type | Contract |
| --- | --- | --- |
| `url` | `string` | The refused URL. |
| `domain` | `string` | The domain being crawled. |
| `disallowRule` | `string` (optional) | The `Disallow` pattern that matched, when one did. |
| `reason` | `RobotsCheckReason` (optional) | `'disallowed-by-rule'` when a rule forbade the URL. `'robots-unavailable'` when the rules could not be fetched. |
| `unavailableCause` | `string` (optional) | What went wrong, when `reason` is `'robots-unavailable'`. |

A `'robots-unavailable'` refusal is a transport failure, not a refusal that the site
published. See [robots](./robots.md) and
[robots availability and permission](../explanation/robots-availability-and-permission.md).

## WorkerInterruptedEvent

A worker fibre was interrupted. It is emitted from the fibre's interrupt handler, so it
appears only in interrupt mode.

| Field | Type | Contract |
| --- | --- | --- |
| `workerId` | `string` | The worker's identifier. |
| `domain` | `string` | The domain the worker served. |
| `url` | `string` | The URL in progress, or `''` when the worker had not started a task. |
| `reason` | `string` | `'external_abort'`, `'max_pages'`, or `'interrupted'` when no stop reason was recorded. |

## DomainStoppedEvent

Interrupt mode stopped a domain's crawl. It is emitted once for each stopped domain.

| Field | Type | Contract |
| --- | --- | --- |
| `domain` | `string` | The domain. |
| `reason` | `string` | `'external_abort'`, `'max_pages'`, or `'interrupted'`. |
| `gracefulMs` | `number` | When `forced` is `false`: milliseconds from the domain start to its completion. When `forced` is `true`: milliseconds from the stop signal to the forced completion. |
| `forced` | `boolean` | `true` when the grace period expired before the workers exited. |

## DomainCompleteEvent

A domain finished one pass. It is emitted exactly once for each domain in each pass.

| Field | Type | Contract |
| --- | --- | --- |
| `domain` | `string` | Hostname of the start URL. |
| `startUrl` | `string` | The start URL of this pass. |
| `finalStartUrl` | `string` | The start URL after a cross-domain redirect, or `startUrl` when none happened. |
| `pagesScraped` | `number` | Pages fetched successfully, one for each `CrawlResultOk`. URLs that `robots.txt` or the URL filters refused are not counted. |
| `pagesAttempted` | `number` | Fetches that produced a result, success or failure. |
| `pagesFailed` | `ReadonlyArray<{ kind: PageFetchErrorKind; count: number }>` | Failed fetches, counted by error kind. |
| `reason` | `DomainCompleteReason` | Why the pass ended. See below. |
| `durationMs` | `number` | Milliseconds from the domain start to completion. |
| `cycle` | `number` | Pass index: `0` for the first pass, then `1`, `2`, … for retry passes. |

| `reason` | Condition |
| --- | --- |
| `'interrupted'` | Interrupt mode recorded a stop reason, and the workers exited within the grace period. It takes precedence over the reasons below. |
| `'interrupt_grace_exceeded'` | Interrupt mode's grace period expired, and the domain was force-completed. |
| `'max_pages'` | The page count reached `maxPages`. |
| `'robots_blocked'` | No fetch was attempted, and at least one URL was refused by `robots.txt`. |
| `'all_fetches_failed'` | At least one fetch was attempted, and every one failed. |
| `'error'` | The domain's health check found a stuck state (no workers with queued work, an invalid queue size, or no progress) and ended the domain. |
| `'queue_empty'` | None of the above: the queue ran out of URLs. |

`domainRetry.retryOn` matches against `reason` and `pagesAttempted`. See
[configuration](./configuration.md#domainretryconfig).

## DomainRetryScheduledEvent

A domain will run again in a retry pass. It is emitted for each such domain before the
`domainRetry.backoffMs` sleep.

| Field | Type | Contract |
| --- | --- | --- |
| `domain` | `string` | Hostname of the start URL. |
| `startUrl` | `string` | The start URL that will run again. |
| `previousReason` | `DomainCompleteReason` | The `reason` of the `DomainCompleteEvent` that triggered the retry. |
| `attempt` | `number` | The cycle that the retry pass will run as: `1` for the first retry. |
| `nextPassAt` | `number` | Epoch milliseconds when the pass is expected to start: the emission time plus `backoffMs`. Informational. |

See [how to retry failed domains](../how-to/retry-failed-domains.md).

## Related pages

- [Configuration](./configuration.md) — the options that control `domainRetry`, `stopMode`,
  and `crossDomainRedirects`.
- [Spider](./spider.md) — `SpiderService`, which emits these events.
- [How to observe crawl events and logs](../how-to/observe-crawl-events-and-logs.md).
- [How to stop a crawl early](../how-to/stop-a-crawl-early.md).
