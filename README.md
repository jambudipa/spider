# @jambudipa/spider

[![CI Status](https://github.com/jambudipa/spider/workflows/Spider%20Scenario%20Tests/badge.svg)](https://github.com/jambudipa/spider/actions)
[![Coverage](https://codecov.io/gh/jambudipa/spider/branch/main/graph/badge.svg)](https://codecov.io/gh/jambudipa/spider)
[![npm version](https://badge.fury.io/js/@jambudipa%2Fspider.svg)](https://badge.fury.io/js/@jambudipa%2Fspider)
[![Node.js Version](https://img.shields.io/node/v/@jambudipa/spider.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A powerful, Effect-based web crawling framework for modern TypeScript applications. Built for type safety, composability, and enterprise-scale crawling operations.

> **⚠️ Pre-Release API**: Spider is currently in pre-release development (v0.x.x). The API may change frequently as we refine the library towards a stable v1.0.0 release. Consider this when using Spider in production environments and expect potential breaking changes in minor version updates.

## 🏆 **Battle-Tested Against Real-World Scenarios**

**Spider successfully handles ALL 16 https://web-scraping.dev challenge scenarios** - the most comprehensive web scraping test suite available:

| ✅ Scenario | Description | Complexity |
|-------------|-------------|------------|
| **Static Paging** | Traditional pagination navigation | Basic |
| **Endless Scroll** | Infinite scroll content loading | Dynamic |
| **Button Loading** | Dynamic content via button clicks | Dynamic |
| **GraphQL Requests** | Background API data fetching | Advanced |
| **Hidden Data** | Extracting non-visible content | Intermediate |
| **Product Markup** | Structured data extraction | Intermediate |
| **Local Storage** | Browser storage interaction | Advanced |
| **Secret API Tokens** | Authentication handling | Security |
| **CSRF Protection** | Token-based security bypass | Security |
| **Cookie Authentication** | Session-based access control | Security |
| **PDF Downloads** | Binary file handling | Special |
| **Cookie Popups** | Modal interaction handling | Special |
| **New Tab Links** | Multi-tab navigation | Special |
| **Block Pages** | Anti-bot detection handling | Anti-Block |
| **Invalid Referer Blocking** | Header-based access control | Anti-Block |
| **Persistent Cookie Blocking** | Long-term blocking mechanisms | Anti-Block |

🎯 **[View Live Test Results](https://github.com/jambudipa/spider/actions/workflows/ci.yml)** | 📊 **All Scenario Tests Passing** | 🚀 **Production Ready**

> **Live Testing**: Our CI pipeline runs all 16 web scraping scenarios against real websites daily, ensuring Spider remains robust against changing web technologies.

### 🔍 **Current Status** (Updated: May 2026)
- ✅ **Core Functionality**: All web scraping scenarios working
- ✅ **Type Safety**: Full TypeScript compilation without errors
- ✅ **Build System**: Package builds successfully for distribution
- ✅ **Test Suite**: 467 unit and integration tests passing (37 files); 15 live scenario files run in CI
- ✅ **Code Quality**: Strict ESLint and Effect checks pass with zero diagnostics

## ✨ Key Features

- **🔥 Effect Foundation**: Type-safe, functional composition with robust error handling
- **⚡ High Performance**: Concurrent crawling with intelligent worker pool management  
- **🤖 Robots.txt Compliant**: Automatic robots.txt parsing and compliance checking
- **🔄 Resumable Crawls**: State persistence and crash recovery capabilities
- **🛡️ Anti-Bot Bypass**: Handles complex blocking mechanisms and security measures
- **🌐 Browser Automation**: Playwright integration for JavaScript-heavy sites
- **📊 Built-in Monitoring**: Comprehensive logging and performance monitoring
- **🎯 TypeScript First**: Full type safety with excellent IntelliSense support

## 🚀 Getting Started

### Installation

```bash
npm install @jambudipa/spider effect
```

### Your First Crawl

```typescript
import {
  CrawlResult,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
} from '@jambudipa/spider'
import { Effect, Layer, Sink } from 'effect'

const program = Effect.gen(function* () {
  // Create spider instance
  const spider = yield* SpiderService
  
  // Set up result collection
  const collectSink = Sink.forEach((result: CrawlResult) =>
    Effect.sync(() => {
      if (CrawlResult.isOk(result)) {
        console.log(`Found: ${result.pageData.title}`)
      }
    })
  )
  
  // Start crawling
  yield* spider.crawl(['https://example.com'], collectSink)
})

const config = makeSpiderConfig({ maxPages: 10, maxDepth: 2 })

const runnable = program.pipe(
  Effect.provide(
    SpiderService.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          SpiderConfig.layerWith(config),
          SpiderEventSinkNoop,
        ),
      ),
    ),
  ),
)

Effect.runPromise(runnable)
```

## 📚 Documentation

**Comprehensive documentation is now available** following the [Diátaxis framework](https://diataxis.fr/) for better learning and reference:

### 🎓 New to Spider?
Start with our **[Tutorial](./docs/tutorials/getting-started.md)** - a hands-on guide that takes you from installation to building advanced scrapers.

### 📋 Need to solve a specific problem?
Check our **[How-to Guides](./docs/how-to/)** for targeted solutions:
- **[Authentication](./docs/how-to/authentication.md)** - Handle logins, sessions, and auth flows
- **[Data Extraction](./docs/how-to/data-extraction.md)** - Extract structured data from HTML
- **[Resumable Operations](./docs/how-to/resumable-operations.md)** - Build fault-tolerant crawlers

### 📚 Need technical details?
See our **[Reference Documentation](./docs/reference/)**:
- **[API Reference](./docs/reference/api-reference.md)** - Complete API documentation
- **[Configuration](./docs/reference/configuration.md)** - All configuration options

### 🧠 Want to understand the design?
Read our **[Explanations](./docs/explanation/)**:
- **[Architecture](./docs/explanation/architecture.md)** - System design and philosophy
- **[Web Scraping Concepts](./docs/explanation/web-scraping-concepts.md)** - Core principles

**📖 [Browse All Documentation →](./docs/README.md)**

## 🛠️ Quick Configuration

```typescript
import { makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  maxDepth: 3,
  maxPages: 100,
  maxConcurrentWorkers: 5,
  ignoreRobotsTxt: false, // Respect robots.txt
  requestDelayMs: 1000
})
```

## Core Concepts

### Spider Configuration

The spider can be configured for different scraping scenarios:

```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

const config = makeSpiderConfig({
  // Crawl limits
  maxDepth: 5,
  maxPages: 1000,
  ignoreRobotsTxt: false,

  // Politeness and concurrency
  requestDelayMs: 2000,
  maxConcurrentWorkers: 3,

  // User agent
  userAgent: 'MyBot/1.0'
});
```

### Middleware System

Pass an ordered array of `SpiderMiddleware` values as `middleware`, and the
crawl runs it around every page fetch: `processRequest` before the fetch (its
headers reach the HTTP adapter), `processResponse` on the parsed page, and
`processException` after the last failed attempt, where a recovery becomes the
page:

```typescript
import { Effect } from 'effect';
import { makeSpiderConfig, type SpiderMiddleware } from '@jambudipa/spider';

const auth: SpiderMiddleware = {
  processRequest: (request) =>
    Effect.succeed(request.withHeaders({ Authorization: 'Bearer my-token' })),
};

const config = makeSpiderConfig({ middleware: [auth] });
```

See the [middleware reference](./docs/reference/middleware.md) for the
rate-limit, logging and statistics middleware.

### Resumable Scraping

With `enableResumability: true`, pass `saveState: { key, persistence }` to
`spider.crawl`. The crawl saves its start URLs as pending and marks each one
done when its site finishes. After a stop, `spider.resume(key, sink,
persistence)` crawls only what is still pending. Any `StatePersistence` works,
including `FileStorageBackend`:

<!-- snippet-check: context
{
  "before": [
    "import { Effect, Sink } from 'effect'",
    "import { CrawlResult, FileStorageBackend, SpiderService, SpiderStateKey } from '@jambudipa/spider'",
    "declare const urls: string[]",
    "declare const sink: Sink.Sink<void, CrawlResult>",
    "declare const key: SpiderStateKey",
    "export const program = Effect.gen(function* () {",
    "const spider = yield* SpiderService"
  ],
  "after": ["})"]
}
-->
```typescript
const persistence = new FileStorageBackend('./spider-state');
yield* persistence.initialize();
yield* spider.crawl(urls, sink, { saveState: { key, persistence } });
// …after a restart:
yield* spider.resume(key, sink, persistence);
```

Follow [How to save and resume crawl progress](./docs/how-to/resumable-operations.md)
for the complete pattern, and see `src/examples/07-resumability-demo.ts`.

### Link Extraction

`LinkExtractorService.extractLinks` reads raw URL strings out of an HTML
string. Resolve and filter them yourself:

```typescript
import { Effect } from 'effect';
import { LinkExtractorService } from '@jambudipa/spider';

const html = `
  <div class="content"><a href="/articles/1">One</a><a href="#top">Top</a></div>
  <form action="/search"></form>
`;

const program = Effect.gen(function* () {
  const extractor = yield* LinkExtractorService;

  const result = yield* extractor.extractLinks(html, {
    restrictCss: ['.content a'],
    attrs: ['href'],
  });
  // result.links: ['/articles/1', '#top']

  const allowed = new Set(['example.com', 'sub.example.com']);
  return result.links
    .map((link) => new URL(link, 'https://example.com'))
    .filter((url) => allowed.has(url.hostname) && !url.pathname.startsWith('/admin'))
    .map((url) => url.href);
}).pipe(Effect.provide(LinkExtractorService.layer));
```

### Interaction-Driven Discovery (v0.15+)

A client-rendered application does not put its asset identities in the delivered
markup — they are fetched only once a control is driven. A crawler that reads
the DOM finds nothing and reports success.

`InteractionDiscoveryService` is the second extraction source alongside
`LinkExtractorService`: rather than reading what is there, it operates the page
and records what results. Give it a Playwright `Page` and the controls you want
driven, and it returns the requests they revealed, each naming the control that
revealed it.

<!-- snippet-check: context
{
  "before": [
    "import { Effect } from 'effect'",
    "declare const page: import('playwright').Page"
  ]
}
-->
```typescript
import { InteractionDiscoveryService } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const discovery = yield* InteractionDiscoveryService;

  const result = yield* discovery.sweep(
    page,
    [
      { id: 'tab-docs', label: 'Documents', selector: '#tab-docs' },
      { id: 'gallery-1', label: 'Gallery, first image', selector: '.thumb:first-child' },
    ],
    {
      // Asset-agnostic by design: narrowing to a class of interest is yours.
      include: (r) => r.resourceType === 'xhr' || r.resourceType === 'media',
      settleMs: 1500,
    }
  );

  for (const request of result.requests) {
    // `revealedBy.label` is what turns an opaque GUID into a nameable thing.
    console.log(request.url, request.revealedBy?.label ?? '(in markup)');
  }
}).pipe(Effect.provide(InteractionDiscoveryService.layer));
```

Three rules it holds to:

- **In-place controls only.** A control that navigates away loses the page being
  measured, and the sweep fails with `SweepNavigatedAwayError` rather than
  reporting identities that belong to a different document.
- **Absent attribution stays absent.** A request seen outside any control's
  window — an `<img>` or `<video src>` in the delivered markup — carries no
  `revealedBy`, rather than being credited to whichever control ran last. Set
  `baselineMs` and navigate with a `commit` wait state to capture those.
- **No vacuous passes.** A sweep that reveals nothing is a failure, not an empty
  success, and the three ways it can be empty are kept apart:
  `NoOracleDeclaredError` (nothing was declared), `NoControlsDrivenError`
  (nothing could be driven), `NothingRevealedError` (drove controls, saw
  nothing).

### Robots.txt: availability is not permission (v0.15+)

`RobotsService` distinguishes what an origin *declared* from what it *failed to
tell you*:

| `/robots.txt` response | Meaning | Outcome |
|---|---|---|
| 2xx | rules published | parsed and obeyed |
| 404 / 410 | no rules published | allowed |
| 5xx, timeout, connection failure, body > 512 KiB | nothing is known | refused |

Every verdict carries a `reason` — `no-rules-published`, `allowed-by-rule`,
`disallowed-by-rule`, or `robots-unavailable` — and `RobotsBlockedEvent` carries
it too, so a transport failure is never mistaken for the target disallowing you.
Set `ignoreRobotsTxt: true` for an origin you control that cannot serve
`/robots.txt` reliably.

Rules resolve by longest-match precedence with `Allow` beating an equal-length
`Disallow`; `*` and `$` wildcards are supported; patterns match path and query.
`robots.txt` is always fetched without credentials, because it is a public
declaration and asking as a signed-in user asks a different question.

## API Reference

### Core Services

- **SpiderService**: Main spider service for web crawling
- **SpiderSchedulerService**: Manages the priority crawl queue and its saved state
- **LinkExtractorService**: Extracts and filters links from HTML content
- **InteractionDiscoveryService**: Discovers identities that only exist after an interaction
- **ResumabilityService**: Handles state persistence and resumption
- **ScraperService**: Low-level HTTP scraping functionality

### Configuration

- **SpiderConfig**: Main configuration interface
- **makeSpiderConfig()**: Factory function for creating configurations

### Middleware

- **MiddlewareManager**: Manages middleware chain
- **LoggingMiddleware**: Logs requests and responses
- **RateLimitMiddleware**: Implements rate limiting
- **UserAgentMiddleware**: Sets custom user agents
- **StatsMiddleware**: Collects scraping statistics

### Storage Backends

- **FileStorageBackend**: File-based state storage
- **PostgresStorageBackend**: PostgreSQL storage (requires database)

## Logging and Observability

Spider exposes two independent observability surfaces, both overridable by client code.

### 1. Diagnostic logs (Effect Logger)

All `Effect.log*` calls inside Spider (`logDebug`, `logInfo`, `logWarning`, `logError`) flow through the standard Effect `Logger` system, with structured fields attached via `Effect.annotateLogs`. Provide a custom `Logger.layer`:

<!-- snippet-check: context
{
  "before": [
    "import { SpiderConfig, SpiderEventSinkNoop, SpiderService } from '@jambudipa/spider'",
    "declare const program: Effect.Effect<void, never, SpiderService>"
  ]
}
-->
```typescript
import { Effect, Layer, Logger, References } from 'effect';

const myLogger = Logger.make(({ logLevel, message, fiber, date }) => {
  const annotations = fiber.getRef(References.CurrentLogAnnotations);
  // Route to pino, datadog, OpenTelemetry, file, etc.
  console.log(JSON.stringify({
    timestamp: date.toISOString(),
    level: logLevel.toUpperCase(),
    fiberId: fiber.id,
    message: Array.isArray(message) ? message.join(' ') : String(message),
    ...annotations,
  }));
});

const spiderLayer = SpiderService.layer.pipe(
  Layer.provide(Layer.mergeAll(SpiderConfig.layer, SpiderEventSinkNoop)),
);

// Provide the logger around the program, or inside SpiderService.layer's
// Layer.provide: a logger given while the layer is built applies to every crawl.
program.pipe(
  Effect.provide(spiderLayer),
  Effect.provide(
    Layer.mergeAll(
      Logger.layer([myLogger]),
      Layer.succeed(References.MinimumLogLevel, 'Info'),
    ),
  ),
);
```

### 2. Domain events (`SpiderEventSink`)

Typed lifecycle and progress signals — `SpiderStart`, `SpiderComplete`, `DomainStart`, `DomainComplete`, `PageScraped` and others — are emitted to a `SpiderEventSink`. (`SpiderError` reports a worker that died with a defect.) The default sink (`SpiderEventSinkNoop`) discards them. Subscribe by providing your own:

<!-- snippet-check: context
{
  "before": [
    "import { SpiderConfig, SpiderService } from '@jambudipa/spider'",
    "declare const analytics: { track: (name: string, properties: unknown) => void }",
    "declare const program: Effect.Effect<void, never, SpiderService>"
  ]
}
-->
```typescript
import { Effect, Layer } from 'effect';
import { SpiderEventSink } from '@jambudipa/spider';

const AnalyticsSink = Layer.succeed(SpiderEventSink, {
  emit: (event) => Effect.sync(() => analytics.track(event._tag, event)),
});

const analyticsLayer = SpiderService.layer.pipe(
  Layer.provide(Layer.mergeAll(SpiderConfig.layer, AnalyticsSink)),
);

program.pipe(Effect.provide(analyticsLayer));
```

`SpiderEvent` is a discriminated union — switch on `_tag` for exhaustive handling.

See `src/examples/10-custom-logging.ts` for a complete example.

## Configuration Options

### Basic

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `ignoreRobotsTxt` | `boolean` | `false` | Skip robots.txt checks |
| `maxDepth` | `number` | — | Maximum BFS depth from start URL; `0` crawls the start URLs only; unset means unlimited |
| `maxPages` | `number` | — | Hard page cap per domain, at least `1`; unset means unlimited |
| `userAgent` | `string` | `'JambudipaSpider/1.0'` | Default user agent string |
| `followRedirects` | `boolean` | `true` | When `false`, a 3xx response is the page; its `Location` is not fetched |
| `respectNoFollow` | `boolean` | `true` | Skip `rel="nofollow"` links and the links of a page whose robots meta says `nofollow` |
| `enableResumability` | `boolean` | `false` | Allow `crawl`'s `saveState` option and `resume` |
| `allowedDomains` | `string[]` | — | Restrict crawling to these domains |
| `blockedDomains` | `string[]` | — | Never crawl these domains |
| `allowedProtocols` | `string[]` | `['http:','https:','file:','ftp:']` | Permitted URL schemes |
| `normalizeUrlsForDeduplication` | `boolean` | `true` | Normalise URLs before dedup |
| `customUrlFilters` | `RegExp[]` | — | Patterns to exclude from crawling |

### Rate Limiting / Workers

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `maxConcurrentWorkers` | `number` | `5` | Worker fibers per domain |
| `concurrency` | `number \| 'unbounded' \| 'inherit'` | `4` | Inter-domain concurrency |
| `requestDelayMs` | `number` | `1000` | Base courtesy delay (ms) |
| `maxRobotsCrawlDelayMs` | `number` | `2000` | Max robots.txt crawl-delay cap (ms) |
| `resultChannelCapacity` | `number \| 'unbounded'` | `'unbounded'` | Buffered `CrawlResult` slots between workers and the sink. Set a positive integer to backpressure workers when the sink lags and keep heap flat under slow I/O sinks — see [docs/how-to/backpressure.md](./docs/how-to/backpressure.md). |
| `staleWorkerThresholdMs` | `number` | `300_000` | Worker-health staleness threshold (ms). Override for slow adapters. |
| `staleWorkerCheckIntervalMs` | `number` | `15_000` | How often the monitor scans for stale workers (ms). |
| `workerHeartbeatMode` | `'per-iteration' \| 'per-attempt'` | `'per-iteration'` | When `'per-attempt'`, heartbeat refreshes between retry attempts so long retry chains aren't flagged dead. |

### URL Filtering

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `fileExtensionFilters` | `FileExtensionFilters` | all enabled | Toggle filtering by file category |
| `technicalFilters` | `TechnicalFilters` | all enabled | Toggle scheme/length/malformed checks |
| `skipFileExtensions` | `string[]` | — | Legacy: explicit extension blocklist (overrides `fileExtensionFilters`) |

### Advanced Config Objects

| Option | Type | Description |
|--------|------|-------------|
| `domainEquivalence` | `DomainEquivalenceConfig` | `www.` handling, protocol strictness, subdomain matching |
| `fetchRetry` | `FetchRetryConfig` | Retry policy: `maxAttempts`, `baseBackoffMs`, `retryOn` |
| `domainRetry` | `DomainRetryConfig` | In-cycle domain-level retry: re-run residual domains after a backoff (v0.14+) |
| `crossDomainRedirects` | `CrossDomainRedirectConfig` | Follow cross-domain redirects from start URLs |
| `userAgentStrategy` | `UserAgentStrategy` | `static`, `rotating`, or `custom` user-agent selection |
| `httpAdapter` | `HttpAdapter \| HttpAdapterSelector` | Pluggable HTTP fetcher; defaults to the built-in undici path (v0.11+) |

## Worker health & long fetches (v0.12+)

The spider's worker loop fires a heartbeat per iteration to drive the dead-worker detector. With slow `HttpAdapter` implementations (TLS-impersonating clients, sidecar APIs) a single task — bounded by `fetchRetry.maxAttempts × adapter timeout + backoff` — can run for minutes, which exceeded the pre-0.12 60 s threshold and got busy workers flagged dead mid-fetch.

Two changes address this:

1. **`STALE_WORKER_THRESHOLD_MS` default bumped 60 s → 300 s.** Matches the worst case of the default `fetchRetry` policy: `maxAttempts (3) × per-attempt timeout (~45 s) + exponential backoff (1 s + 2 s) ≈ 138 s`, with ~160 s headroom. Override per-spider via `staleWorkerThresholdMs` (positive integer, capped at `2_147_483_647` ms).

2. **Opt-in `workerHeartbeatMode: 'per-attempt'`** refreshes the heartbeat on each permitted retry through `Schedule.tap`. Recommended whenever a single attempt can approach `staleWorkerThresholdMs / maxAttempts`.

Sample config for a very slow adapter with 5 retries (worst case = `5 × 60 s + (1 + 2 + 4 + 8) s = 315 s` ≈ 5.25 min, so 600 s gives ~50% headroom):

<!-- snippet-check: context
{
  "before": [
    "import { makeSpiderConfig } from '@jambudipa/spider'",
    "import { HttpAdapter } from '@jambudipa/spider'",
    "declare const gotScrapingAdapter: HttpAdapter"
  ]
}
-->
```typescript
makeSpiderConfig({
  httpAdapter: gotScrapingAdapter,            // slow per-attempt fetcher (~60 s timeout)
  workerHeartbeatMode: 'per-attempt',          // refresh between retries
  staleWorkerThresholdMs: 600_000,             // 10 min
  fetchRetry: { maxAttempts: 5, baseBackoffMs: 1000, retryOn: ['timeout', 'connection_refused'] },
})
```

Note: the default undici adapter returns 5xx responses to the spider as successful fetches (no automatic retry on status code); for status-code-driven retries the adapter must classify them as errors. The retry kinds in the snippet above (`timeout`, `connection_refused`) are the kinds reliably surfaced by the built-in adapter.

The standalone `WorkerHealthMonitor` service (`@jambudipa.io/WorkerHealthMonitor`) shares the new 300 s default but is independent of `SpiderConfig`. Consumers wanting a different threshold for that service provide a custom layer via the `WithThreshold` factory:

```typescript
import { Effect } from 'effect';
import { WorkerHealthMonitor } from '@jambudipa/spider';

// Stricter 60 s detection for a high-throughput producer.
const program = Effect.gen(function* () {
  const monitor = yield* WorkerHealthMonitor;
  // ...
});

Effect.runPromise(
  program.pipe(Effect.provide(WorkerHealthMonitor.WithThreshold(60_000)))
);
```

> **Note on log volume.** The spider emits a debug-level `event: 'worker_heartbeat'` log record for every `reportWorkerHealth` call. With `'per-attempt'` mode under heavy concurrency this can add tens to hundreds of records per second. Default-level loggers filter these out; raise your `minimumLogLevel` to `Debug` only when actively diagnosing heartbeat behaviour.

## In-cycle domain retry (v0.14+)

`fetchRetry` retries an individual page-fetch within `crawlSingle`. When the start URL itself exhausts all retries during a transient burst — cold TLS handshakes, DNS pressure, a noisy neighbour spike — the spider fires `DomainCompleteEvent { reason: 'all_fetches_failed', pagesAttempted: 1 }` and never revisits that domain. Consumers cannot recover within the public API: `domain_complete` is terminal per cycle.

`domainRetry` adds an opt-in second loop layer above `fetchRetry`. When enabled, `Spider.crawl()` runs the start-URL list as a multi-pass loop: pass 0 is the existing behaviour, residual domains matching the `retryOn` predicate are collected, the spider sleeps `backoffMs`, optional `passOverrides` are applied, and the residual set is re-run. Each pass emits its own `DomainCompleteEvent` (now carrying an additive `cycle` field) and a `DomainRetryScheduledEvent` fires between passes so consumers see the lifecycle.

<!-- snippet-check: context
{
  "before": [
    "import { makeSpiderConfig } from '@jambudipa/spider'"
  ]
}
-->
```typescript
makeSpiderConfig({
  fetchRetry: {
    maxAttempts: 3,
    baseBackoffMs: 1000,
    retryOn: ['timeout', 'connection_refused', 'http_5xx', 'http_429'],
  },
  domainRetry: {
    enabled: true,
    maxPasses: 2,                  // 1 = pre-feature behaviour; 2 = pass 0 + one retry
    backoffMs: 60_000,             // sleep between passes
    retryOn: {
      reasons: ['all_fetches_failed'],
      maxPagesAttempted: 1,        // only retry domains that died on the start URL
    },
    passOverrides: {               // optional: apply to retry passes only
      fetchRetry: { maxAttempts: 5, baseBackoffMs: 2000, retryOn: ['timeout', 'connection_refused', 'http_5xx', 'http_429'] },
      // concurrency: 'unbounded',
    },
  },
})
```

**Connection-pool and cache continuity.** Retry passes share the same undici connection pool (process-global), robots cache, result channel, and event sink because every pass lives inside the same `spider.crawl()` invocation. Sockets warmed during pass 0 are available to pass 1; there is no fresh spider instance, no fresh DNS lookup, and no fresh robots fetch. The URL deduplicator is per-pass (each pass gets a fresh `localDeduplicator`) — that is by design, so pass 1 will actually re-attempt the start URL that pass 0 failed.

**Predicate match is conjunctive.** A domain is retried when `event.reason ∈ retryOn.reasons` AND `event.pagesAttempted ≤ retryOn.maxPagesAttempted`. The `pagesAttempted` bound is the gate that distinguishes a transient start-URL failure (the intended case) from a domain that scraped partially before structural failure (NOT the intended case).

**`maxPages` is per-pass; `stopMode` is preserved.** Each pass is a fresh `crawlSingle` invocation with its own URL deduplicator, so `maxPages` is enforced per-pass — a retry pass gets the full budget, not the remainder from pass 0. `SpiderCompleteEvent.totalDomains` counts unique start URLs (not pass invocations); `totalPages` sums scraped pages across all passes since each scrape is real work. Fiber interruption during a retry pass unwinds via Effect's standard interruption, with `stopMode` semantics preserved.

**Validation.** `makeSpiderConfig` rejects, at construction: `maxPasses < 1`, non-integer `maxPasses`, `enabled: true` with `maxPasses < 2` (silent no-op footgun), negative `backoffMs`, empty `retryOn.reasons`, NaN/negative `retryOn.maxPagesAttempted` (`Infinity` permitted), and bad `passOverrides.fetchRetry` (`maxAttempts < 1` or negative `baseBackoffMs`). Default config (`enabled: false`, `maxPasses: 1`) preserves pre-feature behaviour.

**Observability.** Consume both events by switching on `event._tag`:

<!-- snippet-check: context
{
  "before": [
    "import { SpiderEventSink } from '@jambudipa/spider'",
    "import { Effect, Layer } from 'effect'"
  ]
}
-->
```typescript
const sink = Layer.succeed(SpiderEventSink, {
  emit: (event) =>
    Effect.sync(() => {
      switch (event._tag) {
        case 'DomainComplete':
          if (event.cycle > 0) console.log(`retry succeeded for ${event.domain} (cycle ${event.cycle})`);
          break;
        case 'DomainRetryScheduled':
          console.log(`scheduling retry for ${event.domain} at ${new Date(event.nextPassAt).toISOString()}`);
          break;
      }
    }),
});
```

## Interrupt Mode (v0.10+)

By default, when a stop condition fires (`maxPages` reached, queue empty) the spider lets every in-flight fetch finish its full retry schedule before exiting. With production configs (`maxAttempts: 5`, `baseBackoffMs: 1000`) a stuck URL can tail for several minutes per worker.

`stopMode: 'interrupt'` changes this: when a stop condition fires, in-flight fetches are cancelled immediately and workers exit within `gracePeriodMs` (default 5 seconds).

<!-- snippet-check: context
{
  "before": [
    "import { makeSpiderConfig } from '@jambudipa/spider'"
  ]
}
-->
```typescript
makeSpiderConfig({
  maxPages: 50,
  stopMode: 'interrupt',            // cancel in-flight on stop
  // or tune grace period:
  // stopMode: { kind: 'interrupt', gracePeriodMs: 3000 },
})
```

### External abort handle

To abort a running crawl programmatically, pass a `Deferred<void>` via `crawl()` options. Requires `stopMode: 'interrupt'` in the config.

```typescript
import { Deferred, Effect, Fiber, Layer, Sink } from 'effect';
import {
  CrawlResult,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
} from '@jambudipa/spider';

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.log(CrawlResult.isOk(result) ? result.pageData.url : result.url)
);

const program = Effect.gen(function* () {
  const stopSignal = yield* Deferred.make<void>();
  const spider = yield* SpiderService;

  // Fork so we can resolve the stop signal concurrently
  const crawlFiber = yield* Effect.forkChild(
    spider.crawl(['https://example.com'], sink, { externalStopSignal: stopSignal })
  );

  // Abort after 30 seconds
  yield* Effect.sleep('30 seconds');
  yield* Deferred.succeed(stopSignal, undefined);
  return yield* Fiber.join(crawlFiber);
}).pipe(
  Effect.provide(
    SpiderService.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          SpiderConfig.layerWith(makeSpiderConfig({ stopMode: 'interrupt' })),
          SpiderEventSinkNoop,
        ),
      ),
    ),
  ),
);
```

### Interrupt events

Subscribe to new events emitted in interrupt mode via `SpiderEventSink`:

| Event | When emitted |
|-------|-------------|
| `WorkerInterruptedEvent` | Per interrupted worker fiber — fields: `workerId`, `domain`, `url`, `reason` |
| `DomainStoppedEvent` | Per domain that stopped — fields: `domain`, `reason`, `gracefulMs`, `forced` |
| `SpiderStoppedEvent` | When external abort fires — fields: `reason`, `totalDomains`, `totalPages`, `wallclockMs` |

`DomainCompleteEvent.reason` gains two new values: `'interrupted'` (clean exit within grace period) and `'interrupt_grace_exceeded'` (grace period expired, domain force-completed).

## Pluggable HTTP Adapter (v0.11+)

By default the spider fetches pages through `globalThis.fetch` (Node's built-in undici). For sites behind anti-bot CDNs that fingerprint the TLS ClientHello (JA3/JA4), undici's deterministic handshake is rejected before the HTTP layer sees a response. The `httpAdapter` config option lets you swap in a TLS-impersonating fetcher (got-scraping, curl-impersonate sidecar, etc.) without forking the spider.

Provide a single adapter to apply it to every request, or a selector function to dispatch per-request (e.g. route a small set of anti-bot domains to the alternative adapter while the bulk of the crawl stays on undici):

```typescript
import {
  defaultUndiciAdapter,
  makeSpiderConfig,
  type HttpAdapter,
  type HttpAdapterSelector,
} from '@jambudipa/spider';
import { gotScrapingAdapter } from './got-scraping-adapter.js'; // your impl

const promoted = new Set(['example.com', 'other-cdn.com']);
const httpAdapter: HttpAdapterSelector = (req) =>
  promoted.has(new URL(req.url).hostname.replace(/^www\./, ''))
    ? gotScrapingAdapter
    : defaultUndiciAdapter;

makeSpiderConfig({
  stopMode: { kind: 'interrupt', gracePeriodMs: 5000 },
  httpAdapter,
});
```

When `httpAdapter` is undefined, behaviour matches v0.10 exactly (the built-in `defaultUndiciAdapter` is used).

### Adapter contract

An `HttpAdapter` is an object with a single `fetch` method returning an `Effect`:

<!-- snippet-check: context
{
  "before": [
    "import { HttpAdapterError, HttpAdapterRequest, HttpAdapterResponse } from '@jambudipa/spider'",
    "import { Effect } from 'effect'"
  ]
}
-->
```typescript
interface HttpAdapter {
  readonly fetch: (request: HttpAdapterRequest) =>
    Effect.Effect<HttpAdapterResponse, HttpAdapterError>;
}
```

Key contract points:

- **Cancellable.** The returned `Effect` must be cancellable so `stopMode: 'interrupt'` propagates. Wrap promise-based libraries with `Effect.tryPromise` so the auto-injected `AbortSignal` reaches the underlying request.
- **Owns its timeout.** The adapter is responsible for honouring `request.timeoutMs`. The spider does not layer an additional `Effect.timeout` on top.
- **Structured error kinds.** `HttpAdapterError.kind` is drawn from the existing `PageFetchErrorKind` union (`timeout | dns | http_4xx | http_429 | http_5xx | connection_refused | other`) so the spider's `fetchRetry.retryOn` keys keep working unchanged.
- **All status codes return as success.** The built-in `defaultUndiciAdapter` returns 4xx and 5xx responses as `HttpAdapterResponse` with the status code intact (matching v0.10 behaviour where these still get parsed into `PageData`). Custom adapters may opt into failing with `kind: 'http_5xx'` for retry semantics.

---

## Error Handling

Fetch errors are surfaced as `CrawlResultError` values inside the sink — they do not fail the Effect channel. Inspect `result.error.kind` (a `PageFetchErrorKind`) to branch on the failure type:

```typescript
import { CrawlResult, SpiderService } from '@jambudipa/spider';
import { Effect, Sink } from 'effect';

const collectSink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) {
      console.log(`OK: ${result.pageData.title}`);
    } else {
      switch (result.error.kind) {
        case 'timeout':
          console.log(`Timed out: ${result.url}`); break;
        case 'http_4xx':
          console.log(`Client error ${result.error.statusCode}: ${result.url}`); break;
        case 'http_5xx':
          console.log(`Server error ${result.error.statusCode}: ${result.url}`); break;
        case 'dns':
          console.log(`DNS failure: ${result.url}`); break;
        case 'http_429':
          console.log(`Rate limited: ${result.url}`); break;
        default:
          console.log(`Error (${result.error.kind}): ${result.error.message}`);
      }
    }
  })
);

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl('https://example.com', collectSink);
});
```

See `src/examples/09-error-handling-recovery.ts` for a full example.

## Advanced Usage

### Custom Middleware

A middleware is a plain object with optional hooks. Pass it in the `middleware`
option, as shown in [Middleware System](#middleware-system):

```typescript
import { Effect } from 'effect';
import type { SpiderMiddleware } from '@jambudipa/spider';

export const authMiddleware = (apiKey: string): SpiderMiddleware => ({
  processRequest: (request) =>
    Effect.succeed(request.withHeaders({ Authorization: `Bearer ${apiKey}` })),
  processResponse: (response) => Effect.succeed(response),
});
```

### Worker Health Monitoring

`WorkerHealthMonitor` tracks worker records that you report and logs the ones
that stop reporting. The crawl loop has its own stale-worker check and does not
use this service.

```typescript
import { Effect } from 'effect';
import { WorkerHealthMonitor } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const monitor = yield* WorkerHealthMonitor;
  yield* Effect.forkChild(monitor.startMonitoring);

  yield* monitor.recordActivity('worker-1', 'example.com', { fetchStart: true });
  // … do the work …
  const stuck = yield* monitor.getStuckWorkers;
  console.log(`Stuck workers: ${stuck.length}`);
  yield* monitor.removeWorker('worker-1');
});

Effect.runPromise(program.pipe(Effect.provide(WorkerHealthMonitor.layer)));
```

## Development

```bash
# Install dependencies
npm install

# Build the package
npm run build

# Run the unit and integration tests once (bare `npm test` starts watch mode)
npm test -- --run src/test/unit src/test/integration

# Run tests with coverage
npm run test:coverage

# Type checking (must pass)
npm run typecheck

# Validate CI setup locally
npm run ci:validate

# Code quality
npm run lint        # Fails on every ESLint or Effect diagnostic
npm run format     # Formats code consistently
```

### 🛠️ Contributing & Code Quality

**Current State**: The codebase is fully functional with comprehensive test coverage and clean linting.

- ✅ **Functional Changes**: All PRs must pass scenario tests
- ✅ **Type Safety**: TypeScript compilation must succeed
- ✅ **Build System**: Package must build without errors
- ✅ **Code Style**: ESLint configured with Effect-idiomatic rules

**Code Quality Commands**:
```bash
# Check for linting issues
npm run lint

# Fix auto-fixable issues
npm run lint:fix
```

## Repository development guidance

Spider is a TypeScript npm package for Effect-based web crawling. It uses npm,
Vite, Vitest, ESLint, Prettier, and the TypeScript compiler.

The former root `CLAUDE.md` referenced `.claude/templates/CLAUDE.md`. This
README now owns the repository guidance, so update this section when that
template or the project stack changes.

Use British English spelling in prose. Keep public names clear and
tree-shakeable. Keep runtime dependencies small. Define public package entry
points in `src/index.ts` and maintain their TypeScript declarations.

Add unit tests for public APIs. Add integration tests for important workflows.
Use descriptive test names in the form `should [behaviour] when [condition]`.
Validate external input, avoid secrets in code or published artifacts, and
consider bundle size and memory use in long-running crawls. Maintain at least
80% test coverage when coverage measurement applies.

The root layout uses `src/` for package code and tests, `docs/` for user
documentation, `.claude/` for project tooling, and `package.json` for the npm
contract. Build artifacts belong in `dist/`; do not treat them as source.

Before a release, run the relevant tests, type checks, build, lint, and
documentation checks. Use Changesets for version changes and publishing. When
the project stack changes, update this section rather than creating a separate
root instruction file. Confirm tests, coverage, security review, documentation,
TypeScript compilation, and bundle size before publishing.

<!-- docs-audit:maintenance -->

## Keeping the documentation current

This repository documents itself under three rules, and `npm run docs:audit` proves all three.
CI runs the same command, so a change that breaks a rule fails the build.

1. **Every declaration carries a JSDoc block** — exported, public, private, or internal alike.
   Say why the thing exists and what a caller must know. Do not restate the signature.
2. **Every folder that holds source files carries a `README.md`** describing what the folder is
   for. One file, not two: every agent and every reader opens the same text.
3. **This block stays in the root `README.md`.** The root `AGENTS.md` and `CLAUDE.md` point at
   that file rather than repeating it.

When you change the code:

- Write or update the JSDoc block in the same commit as the declaration it describes. A stale
  block is worse than no block, because a reader trusts it.
- Update the folder's `README.md` when you change what the folder is for, add a new entry point,
  or move code in or out of it.
- Add a `README.md` when you add a folder.
- Run `npm run docs:audit` before you commit.

## License

MIT License - see [LICENSE](LICENSE) file for details.

## 📚 Complete Documentation

All documentation is organized in the [`/docs`](./docs/) directory following the [Diátaxis framework](https://diataxis.fr/):

- **🎓 [Tutorial](./docs/tutorials/)** - Learning-oriented lessons for getting started
- **📋 [How-to Guides](./docs/how-to/)** - Problem-solving guides for specific tasks
- **📚 [Reference](./docs/reference/)** - Technical reference and API documentation  
- **🧠 [Explanation](./docs/explanation/)** - Understanding-oriented documentation

**📖 [Start with the Documentation Index →](./docs/README.md)**

## Support

- [GitHub Issues](https://github.com/jambudipa/spider/issues) - Bug reports and feature requests
- [Documentation](./docs/) - Comprehensive guides and reference material
- [Tutorial](./docs/tutorials/getting-started.md) - Step-by-step learning guide

---

Built with ❤️ by [JAMBUDIPA](https://jambudipa.io)
