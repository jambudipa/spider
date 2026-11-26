---
title: How to handle robots.txt
doc-type: how-to
sources: [src/lib/Robots/, src/lib/Config/SpiderConfig.service.ts, src/lib/Logging/SpiderEventSink.ts, src/lib/Spider/Spider.service.ts]
---

# How to handle robots.txt

> **TL;DR:** The spider obeys `robots.txt` by default and refuses a URL both when a rule
> disallows it and when the file could not be read. Subscribe to `RobotsBlocked` events and
> branch on `reason` to tell those two cases apart. Cap a long `Crawl-delay` with
> `maxRobotsCrawlDelayMs`, and set `ignoreRobotsTxt: true` only for an origin you control.

## When you need this

Read this when a crawl fetches fewer pages than you expect, when a domain finishes with
`reason: 'robots_blocked'`, or when you crawl your own origin and it serves no reliable
`/robots.txt`.

## Prerequisites

- A working crawl. See [Getting started](../tutorials/getting-started.md).
- Familiarity with event sinks. See [How to observe crawl events and logs](./observe-crawl-events-and-logs.md).

## What the spider does by default

Before each fetch, a worker asks `RobotsService` about the URL. The service fetches
`/robots.txt` once per origin and caches the outcome for the life of the spider:

| `/robots.txt` response | Verdict `reason` | URL |
|---|---|---|
| 404 or 410 | `no-rules-published` | allowed |
| 2xx, a rule allows the URL or no rule matches | `allowed-by-rule` (or `no-rules-published` when the file holds no rules) | allowed |
| 2xx, a rule disallows the URL | `disallowed-by-rule` | refused |
| any other status (5xx, 401, 403, 429, …), a network failure, or a body over 512 KiB | `robots-unavailable` | refused |

The crawl checks each URL as its own user agent. A group that names the user agent's product
token (`MyBot` for `userAgent: 'MyBot/1.0'`) applies instead of the `User-agent: *` group, with
its `Allow` and `Disallow` rules and its `Crawl-delay`. When no group names the agent, the `*`
group applies.

When a URL is refused, the worker skips it, emits a `RobotsBlockedEvent`, and moves on. When
every URL on a domain is refused and none is fetched, the domain's `DomainCompleteEvent`
carries `reason: 'robots_blocked'`.

## Steps: tell a disallowed URL from an unreadable robots.txt

1. **Provide an event sink** that handles the `RobotsBlocked` tag.
2. **Branch on `event.reason`.** `disallowed-by-rule` is the origin's published decision, and
   `event.disallowRule` names the pattern. `robots-unavailable` means nothing is known, and
   `event.unavailableCause` says why.
3. **Watch `DomainComplete`** for `reason: 'robots_blocked'` to catch a domain that yielded
   nothing.

```typescript
import {
  CrawlResult,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSink,
  SpiderService,
} from '@jambudipa/spider';
import { Effect, Layer, Sink } from 'effect';

const RobotsAwareSink = Layer.succeed(SpiderEventSink, {
  emit: (event) => {
    if (event._tag === 'RobotsBlocked') {
      switch (event.reason) {
        case 'disallowed-by-rule':
          return Effect.logInfo(
            `${event.url} is disallowed by "${event.disallowRule}"`
          );
        case 'robots-unavailable':
          return Effect.logWarning(
            `${event.domain}: robots.txt could not be read (${event.unavailableCause}); ${event.url} was not fetched`
          );
        default:
          return Effect.void;
      }
    }
    if (event._tag === 'DomainComplete' && event.reason === 'robots_blocked') {
      return Effect.logWarning(`${event.domain}: every URL was refused by robots.txt`);
    }
    return Effect.void;
  },
});

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl(
    ['https://example.com'],
    Sink.forEach((_result: CrawlResult) => Effect.void)
  );
});

Effect.runPromise(
  program.pipe(
    Effect.provide(
      SpiderService.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            SpiderConfig.layerWith(makeSpiderConfig({ maxPages: 20 })),
            RobotsAwareSink
          )
        )
      )
    )
  )
);
```

### Respond to each reason

- **`disallowed-by-rule`:** respect it. Remove the URL from your start list, or narrow the
  crawl with `allowedDomains` or `customUrlFilters` so the spider stops queueing it.
- **`robots-unavailable`:** treat it as a transport problem. Check `unavailableCause`: an
  HTTP status points at the origin, and a fetch error points at DNS, TLS, or your network.
  The outcome is cached for the spider's lifetime, so retry the domain from a new spider
  instance once the cause is fixed.

## Variations

### Crawl an origin you control that has no reliable robots.txt

If your own origin answers `/robots.txt` with 5xx, 403, or a timeout, every URL on it is
refused. Fix the origin to answer 404 when it has no rules: a 404 allows everything. If you
cannot change the origin, turn the check off for that crawl and keep the crawl fenced to the
origin:

```typescript
import {
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
} from '@jambudipa/spider';
import { Layer } from 'effect';

const internalSpider = SpiderService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      SpiderConfig.layerWith(
        makeSpiderConfig({
          ignoreRobotsTxt: true,
          allowedDomains: ['intranet.example.internal'],
        })
      ),
      SpiderEventSinkNoop
    )
  )
);
```

`ignoreRobotsTxt` applies to the whole spider, not to one origin. Build a separate spider
layer for your own origin rather than setting it on a spider that also crawls third parties.
With the check off, the spider also stops applying `Crawl-delay`.

### Cap a long Crawl-delay

When the matching group publishes `Crawl-delay`, the worker sleeps for it before each fetch,
in addition to `requestDelayMs`. `maxRobotsCrawlDelayMs` caps that sleep; its default is
2000 ms. When the cap applies, the spider logs `capping robots.txt delay` at info level.
Raise the cap to honour longer delays:

<!-- snippet-check: context
{
  "before": [
    "import { makeSpiderConfig } from '@jambudipa/spider'"
  ]
}
-->
```typescript
const politeConfig = makeSpiderConfig({
  requestDelayMs: 500,
  maxRobotsCrawlDelayMs: 10_000,
});
```

### Check a URL before you start a crawl

Ask `RobotsService` directly to vet a start list. The verdict has the same `reason` values:

```typescript
import { RobotsService } from '@jambudipa/spider';
import { Effect } from 'effect';

const preflight = (url: string) =>
  Effect.gen(function* () {
    const robots = yield* RobotsService;
    const check = yield* robots.checkUrl(url);

    switch (check.reason) {
      case 'robots-unavailable':
        yield* Effect.logWarning(`Unknown rules for ${url}: ${check.unavailableCause}`);
        break;
      case 'disallowed-by-rule':
        yield* Effect.logInfo(`Disallowed by ${check.disallowRule}`);
        break;
      case 'no-rules-published':
      case 'allowed-by-rule':
        break;
    }
    return check;
  }).pipe(Effect.provide(RobotsService.layer));
```

This service instance has its own cache. The spider builds its own `RobotsService` and
fetches `/robots.txt` again.

## Related

- [Robots reference](../reference/robots.md) — `RobotsService`, `RobotsCheck`, and
  `RobotsCheckReason`.
- [Events reference](../reference/events.md) — `RobotsBlockedEvent` and `DomainCompleteEvent`.
- [Configuration reference](../reference/configuration.md) — `ignoreRobotsTxt` and
  `maxRobotsCrawlDelayMs`.
- [Why availability is not permission](../explanation/robots-availability-and-permission.md)
  — why an unreadable file refuses while a missing file allows.
