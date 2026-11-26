---
title: How to retry failed fetches and domains
doc-type: how-to
sources: [src/lib/Config/SpiderConfig.service.ts, src/lib/Spider/Spider.service.ts, src/lib/Logging/SpiderEventSink.ts]
---

# How to retry failed fetches and domains

> **TL;DR:** Tune `fetchRetry` to retry a single page fetch with exponential backoff.
> Turn on `domainRetry` to run a whole domain again, after a pause, when its pass
> failed outright. Watch `DomainRetryScheduled` events and the `cycle` field on
> `DomainComplete` to follow the passes.

## When you need this

Transient failures (timeouts, cold TLS handshakes, DNS pressure, a short 5xx burst)
lose pages. `fetchRetry` covers a page that fails a few times in a row. It does not
help when the start URL itself fails every attempt: the domain then completes with
`reason: 'all_fetches_failed'` and the spider does not visit it again. Use
`domainRetry` for that case.

## Prerequisites

- A working crawl with `SpiderService`, `SpiderConfig` and a `SpiderEventSink`
  layer. See [Getting started](../tutorials/getting-started.md).
- To retry on HTTP 5xx or 429, an adapter that fails with those kinds. The built-in
  adapter returns every status code as a success. See
  [Fail on 5xx to opt into retries](use-a-custom-http-adapter.md#fail-on-5xx-to-opt-into-retries).

## Steps

### 1. Tune the page-fetch retry

```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

export const pageRetry = makeSpiderConfig({
  fetchRetry: {
    maxAttempts: 5,
    baseBackoffMs: 2000,
    retryOn: ['timeout', 'connection_refused', 'http_5xx', 'http_429'],
  },
});
```

| Field           | Meaning                                                                         |
| --------------- | ------------------------------------------------------------------------------- |
| `maxAttempts`   | Total attempts, including the first. An integer of 1 or more.                   |
| `baseBackoffMs` | The first delay. Each later delay doubles: 2 000, 4 000, 8 000 ms, and so on.    |
| `retryOn`       | The `PageFetchErrorKind` values to retry. Any other kind fails at once.          |

When you omit `fetchRetry`, the spider uses `defaultFetchRetry`: 3 attempts, a
1 000 ms base backoff, and `retryOn: ['timeout', 'http_5xx', 'http_429']`. The
default does not retry `dns` or `connection_refused`. `makeSpiderConfig` throws a
`ConfigError` when `maxAttempts` is not a positive integer.

When the attempts run out, the sink receives a `CrawlResultError`. Its
`error.attemptsMade` gives the real number of attempts.

### 2. Turn on domain retry

```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

export const config = makeSpiderConfig({
  fetchRetry: {
    maxAttempts: 3,
    baseBackoffMs: 1000,
    retryOn: ['timeout', 'connection_refused', 'http_5xx', 'http_429'],
  },
  domainRetry: {
    enabled: true,
    maxPasses: 2,
    backoffMs: 60_000,
    retryOn: {
      reasons: ['all_fetches_failed'],
      maxPagesAttempted: 1,
    },
  },
});
```

With this configuration, `crawl()` runs pass 0 as usual. A domain is a residual when
its `DomainComplete` reason is in `retryOn.reasons` **and** its `pagesAttempted` is at
most `retryOn.maxPagesAttempted`. After pass 0, the spider sleeps `backoffMs` and runs
the residual start URLs again. It repeats until no residuals remain or it has run
`maxPasses` passes.

| Field                        | Meaning                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `enabled`                    | The master switch. When `false`, only pass 0 runs.                               |
| `maxPasses`                  | Total passes, including pass 0. Must be 2 or more when `enabled` is `true`.      |
| `backoffMs`                  | The pause before each retry pass, in milliseconds. 0 or more.                    |
| `retryOn.reasons`            | The `DomainComplete` reasons to retry. Must not be empty.                        |
| `retryOn.maxPagesAttempted`  | The upper bound on `pagesAttempted`. 0 or more; `Infinity` is allowed.           |
| `passOverrides`              | Optional settings for retry passes only. See [Variations](#variations).          |

The default, `defaultDomainRetry`, is disabled: `enabled: false`, `maxPasses: 1`,
`backoffMs: 60_000`, and `retryOn: { reasons: ['all_fetches_failed'],
maxPagesAttempted: 1 }`. `makeSpiderConfig` throws a `ConfigError` for an invalid
value in any of these fields.

`maxPagesAttempted: 1` keeps retries to domains that died on the start URL. A domain
that scraped several pages and then failed has a structural problem, and a second
pass is unlikely to fix it.

The `reasons` you can list are `queue_empty`, `max_pages`, `error`, `robots_blocked`,
`all_fetches_failed`, `interrupted` and `interrupt_grace_exceeded`.

### 3. Follow the passes

```typescript
import { SpiderEventSink } from '@jambudipa/spider';
import { Effect, Layer } from 'effect';

export const RetryEventsSink = Layer.succeed(SpiderEventSink, {
  emit: (event) =>
    Effect.sync(() => {
      switch (event._tag) {
        case 'DomainRetryScheduled':
          console.log(
            `retry ${event.attempt} for ${event.domain} after ${event.previousReason}, ` +
              `at ${new Date(event.nextPassAt).toISOString()}`
          );
          break;
        case 'DomainComplete':
          console.log(
            `${event.domain} cycle ${event.cycle}: ${event.reason}, ` +
              `${event.pagesScraped} pages`
          );
          break;
      }
    }),
});
```

- `DomainRetryScheduled` fires once for each residual domain, **before** the backoff
  sleep. `attempt` is the cycle that the retry pass runs at (1 for the first retry).
  `previousReason` is the reason from the pass that just ended. `nextPassAt` is the
  expected start time in epoch milliseconds.
- `DomainComplete` fires once for each domain in each pass. `cycle` is 0 for pass 0
  and goes up by one for each retry pass. A `cycle` above 0 with a reason other than
  `all_fetches_failed` means that the retry recovered the domain.
- In the `SpiderComplete` event, `details.totalDomains` counts the unique start URLs,
  not the passes. `details.totalPages` adds up the pages scraped in all passes.

## Variations

### Change settings for retry passes only

`passOverrides` applies only to passes with a `cycle` of 1 or more. Pass 0 always uses
the base configuration.

```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

export const withOverrides = makeSpiderConfig({
  domainRetry: {
    enabled: true,
    maxPasses: 3,
    backoffMs: 30_000,
    retryOn: { reasons: ['all_fetches_failed'], maxPagesAttempted: 1 },
    passOverrides: {
      concurrency: 1,
      fetchRetry: {
        maxAttempts: 5,
        baseBackoffMs: 2000,
        retryOn: ['timeout', 'connection_refused', 'http_5xx', 'http_429'],
      },
    },
  },
});
```

`passOverrides.concurrency` sets how many domains a retry pass runs at the same time.
`passOverrides.fetchRetry` replaces `fetchRetry` for the retry pass and is validated
like `fetchRetry`.

### Know what each pass shares

All passes run inside the same `crawl()` call. They share the connection pool, the
robots.txt cache, the result channel and the event sink. Each pass gets its own URL
deduplicator, so a retry pass fetches the failed start URL again. `maxPages` applies
to each pass separately: a retry pass gets the full page budget.

### Keep the budget inside the worker-health threshold

A long `fetchRetry` chain can run past the stale-worker threshold and be reported as a
dead worker. See [How to tune worker health](tune-worker-health.md).

## Related

- [Configuration reference](../reference/configuration.md): `fetchRetry` and `domainRetry`.
- [Events reference](../reference/events.md): `DomainRetryScheduledEvent` and
  `DomainCompleteEvent`.
- [Errors reference](../reference/errors.md): `ConfigError` and `PageFetchErrorKind`.
- [About the retry layers](../explanation/retry-layers.md): why there are two retry
  loops.
