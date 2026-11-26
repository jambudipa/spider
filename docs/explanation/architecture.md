---
title: About Spider's architecture
doc-type: explanation
sources: [src/lib/Spider/Spider.service.ts, src/lib/Config/SpiderConfig.service.ts, src/lib/Logging/SpiderEventSink.ts, src/lib/Scraper/Scraper.service.ts, src/lib/HttpAdapter/, src/lib/Robots/Robots.service.ts, src/lib/UrlDeduplicator/UrlDeduplicator.service.ts, src/lib/LinkExtractor/LinkExtractor.service.ts, src/lib/Resumability/, src/lib/Middleware/SpiderMiddleware.ts, src/index.ts]
---

# About Spider's architecture

> **TL;DR:** Spider is a set of Effect services. `SpiderService` is the crawler; you build it from a `SpiderConfig` and a `SpiderEventSink`, and it builds its own robots, scraper, deduplicator and link-extractor services. Each start domain gets its own queue, deduplicator and pool of worker fibers, and every result passes through one shared channel to your sink, one at a time. Fetch failures become data in that stream rather than failures of the crawl.

This page explains how a crawl is put together and why. It is background reading. For the steps, start with the [getting-started tutorial](../tutorials/getting-started.md); for the exact contracts, see the [Spider reference](../reference/spider.md) and the [configuration reference](../reference/configuration.md).

## Why Effect

A crawler spends its life waiting on things that fail: DNS, TLS handshakes, slow servers, rate limits, parsers fed broken markup. It also runs many of those waits at once, and it must be able to stop them cleanly. Effect gives Spider three things that make that manageable.

- **Typed failures.** A fetch can fail in a small, named set of ways, and the type system carries them. Retry policy can then match on a failure kind instead of on a string.
- **Structured concurrency.** Workers are child fibers of the crawl. When the crawl ends or is interrupted, its workers, monitors and queues end with it. Nothing keeps running in the background after `crawl` returns.
- **Services and layers.** Every dependency is a service that a layer provides. You can swap a dependency, such as the event sink or the HTTP adapter, without touching the crawler.

The cost is that a Spider program is an Effect program. You cannot call `crawl` and await a promise without first building a layer and running an effect. The library accepts that cost because the alternative, a promise-based crawler with ad-hoc cancellation, cannot stop a crawl in the middle of a retry chain.

## The services and how they compose

`SpiderService.layer` needs two things from you and builds the rest itself:

```text
SpiderService.layer
├── needs from you
│   ├── SpiderConfig       configuration, from SpiderConfig.layer or SpiderConfig.layerWith(...)
│   └── SpiderEventSink    where progress events go, for example SpiderEventSinkNoop
└── builds internally
    ├── RobotsService          fetches, caches and applies robots.txt
    ├── ScraperService         fetches a page through the HTTP adapter and parses it into PageData
    ├── UrlDeduplicatorService remembers which URLs a domain has already claimed
    └── LinkExtractorService   finds links in fetched HTML
```

The spider reads its configuration once, when the layer is built, and keeps it. That is why `crawl` does not list `SpiderConfig` as a requirement: the configuration belongs to the spider instance, not to each call.

The event sink is also captured at construction, so the sink you provide to `SpiderService.layer` is the one every crawl of that instance uses. Logging is different. Spider's log calls run in the fiber that calls `crawl`, so they use the logger of *your* program. A logger layer placed inside the spider's own `Layer.provide` does not reach the crawl. [How to observe crawl events and logs](../how-to/observe-crawl-events-and-logs.md) shows where to put it.

### Services outside the crawl

`src/index.ts` exports more services than the crawler uses. `BrowserEngineService`, `InteractionDiscoveryService`, `SessionValidationService`, `WebScrapingEngine`, the HTTP client services (`CookieManager`, `SessionStore`, `TokenExtractor`, `EnhancedHttpClient`), `StateManager` and `WorkerHealthMonitor` are independent tools. You compose them yourself. `SpiderService` does not call them.

The middleware classes are in the same position. `MiddlewareManager`, `RateLimitMiddleware`, `LoggingMiddleware`, `UserAgentMiddleware` and `StatsMiddleware` process request and response values that you pass to them. `crawl` does not run a middleware chain, and `SpiderConfig` has no middleware option. To change requests that the crawler sends, use a custom [HTTP adapter](../how-to/use-a-custom-http-adapter.md).

Keeping these services separate keeps the crawler's dependency graph small. A consumer who only wants HTTP crawling does not pay for Playwright, and a consumer who drives a browser does not need the crawler at all.

## What happens during a crawl

### Before any page is fetched

`crawl` accepts one URL, a `StartUrlEntry`, or a list of either. It first removes duplicate start URLs, using the configured domain-equivalence rules. It then probes each start URL, and any `fallbackUrls`, with a `HEAD` request, and picks the first that answers. A `StartUrlChosen` event records the choice.

Each chosen start URL becomes its own *domain crawl*. Domain crawls run in parallel, up to the `concurrency` setting.

### Inside a domain crawl

Each domain crawl owns:

- an unbounded queue of crawl tasks, each with a URL and a depth;
- a fresh URL deduplicator, so one domain's history never affects another;
- `maxConcurrentWorkers` worker fibers;
- a worker-health monitor and a failure detector, which log warnings when workers stop reporting or the domain stops making progress.

A worker repeats one loop. It takes a task and asks the deduplicator to claim the URL. It then checks the URL against the configuration filters and against `robots.txt`. It waits for the robots `Crawl-delay`, capped by `maxRobotsCrawlDelayMs`, and then for `requestDelayMs`. Then it asks `ScraperService` to fetch and parse the page, under the `fetchRetry` schedule. On success it emits `PageScraped`, sends a `CrawlResultOk` to the result channel, and, while the depth is below `maxDepth`, queues the page's links. Links are followed only on the start domain.

The domain ends when its queue is empty and no worker is busy, or when `maxPages` is reached, or when a stop signal arrives. Exactly one `DomainComplete` event reports how it ended.

Politeness lives in this loop. `requestDelayMs` is a wait inside each worker, not a rate for the whole domain, so a domain with five workers can send about five requests per delay period. The options `maxConcurrentRequests` and `maxRequestsPerSecondPerDomain` are part of `SpiderConfig`, but the crawl loop does not read them. To be gentler with a site, lower `maxConcurrentWorkers` or raise `requestDelayMs`.

### The result channel

Every domain crawl writes to one shared channel, and one fiber reads that channel into your sink. This design has two consequences:

- **Your sink never runs concurrently with itself.** A sink that appends to a file or a database table does not need its own lock, even when many domains crawl at once.
- **A slow sink can hold results in memory.** By default the channel is unbounded, and each buffered `CrawlResultOk` holds a page's full HTML. Set `resultChannelCapacity` to a number and workers wait when the channel is full, so fetching slows to the speed of the sink. [How to bound the result channel](../how-to/backpressure.md) covers the trade-off.

When every domain has finished, the crawl closes the channel, waits for the sink to drain it, emits `SpiderComplete`, and returns. If your sink fails, the crawl fails with that error.

## Failures are data

A page that cannot be fetched does not fail `crawl`. After the `fetchRetry` schedule runs out, the worker sends a `CrawlResultError` to the sink. That value carries a `PageFetchError`, with a `kind` (`timeout`, `dns`, `http_4xx`, `http_429`, `http_5xx`, `connection_refused` or `other`), the number of attempts, and the time spent.

This choice makes a crawl of a thousand pages with three broken links a successful crawl that reports three errors, which is what a caller usually wants. It also puts every outcome in one place, the sink, so you do not need to watch the result stream and the error channel separately.

An HTTP error response is not automatically a failure. The default adapter returns 4xx and 5xx responses as ordinary pages with their status code, because a server that answered did answer. A custom adapter can choose to fail on a status code instead, so that `fetchRetry` retries it.

Spider has a second, coarser retry layer above `fetchRetry`: `domainRetry` reruns a whole domain whose start URL failed. [About the retry layers](retry-layers.md) explains why there are two.

## Two observability channels

Spider reports in two ways, and they serve different readers.

- **Events** (`SpiderEventSink`) are typed values with a fixed shape, such as `PageScraped`, `RobotsBlocked` and `DomainComplete`. They are for programs: progress bars, metrics, stored crawl summaries, test assertions. Because they are part of the public API, their fields are a contract.
- **Logs** (Effect `Logger`) are messages for people diagnosing a problem. They carry structured annotations, but their wording can change between releases.

Keeping them apart means you can discard all logs in production and still have reliable progress data, or turn on debug logs without changing what your dashboard receives.

## Configuration as a value

`makeSpiderConfig` validates the options and returns a `SpiderConfigService` value. Invalid combinations, such as a `domainRetry` with `enabled: true` and `maxPasses: 1`, are rejected when you build the configuration, not halfway through a crawl. Because the configuration is a plain value, a crawl can derive a variant of it, which is how `domainRetry.passOverrides` applies a different `fetchRetry` to retry passes only.

## Resumability

Resumability is a separate service, not a mode of the crawler. `ResumabilityService` owns how crawl state is stored, through a persistence strategy and a storage backend such as `FileStorageBackend` or `PostgresStorageBackend`. `spider.resume` needs `enableResumability: true` and a `SpiderSchedulerService`. It reads the pending URLs from the saved state and crawls them again with `crawl`. [How to use resumable operations](../how-to/resumable-operations.md) shows the wiring.

## Trade-offs

- **Per-domain isolation over global coordination.** Each domain has its own queue, deduplicator and workers. Domains cannot slow each other down or share a bug in their state, but the spider has no global page budget: `maxPages` applies to each domain.
- **Start-domain restriction is fixed.** The crawler always stays on the domain of each start URL, as `domainEquivalence` defines it: `www.` and subdomain handling decide what counts as the same domain. With several start URLs, `allowedDomains` and `blockedDomains` are ignored, and a warning is logged. This rules out accidental crawls of the open web. The price is that a crawl cannot follow a link to an unrelated domain; list that domain as another start URL instead.
- **A sink that serialises.** One reader for all results makes sinks simple to write, but a sink that does slow work in-line becomes the bottleneck. Fork slow work, or bound the channel.

## Related

- [Spider reference](../reference/spider.md) and [configuration reference](../reference/configuration.md).
- [Events reference](../reference/events.md).
- [Web scraping concepts](web-scraping-concepts.md).
- [About the retry layers](retry-layers.md).
- [Robots.txt: availability is not permission](robots-availability-and-permission.md).
