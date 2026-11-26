---
title: Package entry point
doc-type: reference
sources: [src/index.ts, package.json]
---

# Package entry point

> **TL;DR:** `@jambudipa/spider` has one import path, `.`, which re-exports 233 names from
> `src/index.ts`. This page lists every export with its kind, a one-line contract, and the
> module page that documents it in full. The package is ESM-only and needs `effect`,
> `cheerio`, `domhandler`, `tough-cookie`, and `tslib` as peer dependencies.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | Every export below. ESM only: the `types` condition resolves `dist/index.d.ts`; the `import` and `default` conditions resolve `dist/index.js`. |
| `@jambudipa/spider/package.json` | The package manifest. |

No other subpath is exported. Node.js `^22.19.0 || ^24.0.0 || >=26.0.0` is required.

| Peer dependency | Version range |
| --- | --- |
| `effect` | `4.0.0-rc.112` |
| `cheerio` | `^1.1.2` |
| `domhandler` | `^5.0.3` |
| `tough-cookie` | `^6.0.0` |
| `tslib` | `^2.3.0` |

## Kinds

| Kind | Meaning |
| --- | --- |
| service | A `Context.Service` class: the key that `yield*` reads from the Effect context. Most carry a static `layer`. |
| layer | A `Layer` value that supplies a service. |
| type | A TypeScript type, interface, or a class exported as a type only. It has no runtime value. |
| class | A runtime class: a tagged error, an event, a `Schema.Class`, or a plain implementation. |
| function | A function value. |
| constant | A non-function value, including an `Effect` that builds a service. |
| enum | A TypeScript `enum`. |

## Minimal layer composition

`SpiderService.layer` needs a `SpiderConfig` and a `SpiderEventSink`. It supplies the robots,
scraper, URL-deduplication, and link-extraction services itself.

```ts
import { Effect, Layer, Sink } from 'effect';
import {
  CrawlResult,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
} from '@jambudipa/spider';

const SpiderLive = SpiderService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      SpiderConfig.layerWith(makeSpiderConfig({ maxPages: 10, maxDepth: 2 })),
      SpiderEventSinkNoop,
    ),
  ),
);

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl(
    ['https://example.com'],
    Sink.forEach((result: CrawlResult) =>
      Effect.sync(() => {
        if (CrawlResult.isOk(result)) console.log(result.pageData.url);
      }),
    ),
  );
});

Effect.runPromise(program.pipe(Effect.provide(SpiderLive)));
```

## Export index

### Spider

Full reference: [Spider](spider.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `SpiderService` | service | Crawls start URLs and sends each `CrawlResult` to a caller sink; also resumes a saved session. `SpiderService.layer` needs `SpiderConfig` and `SpiderEventSink`. |
| `CrawlResult` | type, constant | The union `CrawlResultOk \| CrawlResultError`; the constant holds the `isOk` and `isError` guards. |
| `CrawlResultOk` | type | Successful result, `_tag: 'ok'`, with the scraped `pageData`. |
| `CrawlResultError` | type | Failed result, `_tag: 'error'`, with a typed `PageFetchError`. |
| `CrawlTask` | type | One URL to crawl and its depth. |
| `StartUrlEntry` | type | One start entry: a primary `url` and ordered fallbacks. A plain string becomes `{ url }`. |
| `SpiderLinkExtractionOptions` | type | Optional link-extraction behaviour that the spider applies to each page. |
| `DataExtractionConfig` | type | `Record<string, DataExtractionFieldConfig>`: field names mapped to extraction rules. |
| `DataExtractionFieldConfig` | type | A CSS selector string or a `FieldExtractionConfig`. |
| `FieldExtractionConfig` | type | Rule that extracts one field from the page. |
| `NestedFieldConfig` | type | Rule that extracts a nested field from an element. |
| `PageFetchError` | type | Normalised fetch failure: `kind`, `durationMs`, `statusCode`, `message`, `attemptsMade`. |
| `PageFetchErrorKind` | type | `'timeout' \| 'dns' \| 'http_4xx' \| 'http_429' \| 'http_5xx' \| 'connection_refused' \| 'other'`. |
| `SPIDER_DEFAULTS` | constant | Frozen operational thresholds, for example `STALE_WORKER_THRESHOLD_MS` (300 000 ms). |

### Configuration

Full reference: [Configuration](configuration.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `SpiderConfig` | service | Supplies the resolved configuration. `SpiderConfig.layer` uses defaults; `SpiderConfig.layerWith(config)` uses a caller value. |
| `makeSpiderConfig` | function | Builds a complete `SpiderConfigService` from partial options and defaults; throws `ConfigError` for invalid options. |
| `SpiderConfigOptions` | type | Every configuration option: limits, filters, rate limits, retry, stop mode, adapter. |
| `SpiderConfigService` | type | The read interface over a resolved configuration. |
| `DomainEquivalenceConfig` | type | How `www.`, protocol, and subdomain differences count as the same domain. |
| `defaultDomainEquivalence` | constant | Default domain-equivalence settings. |
| `FetchRetryConfig` | type | Per-fetch retry policy: `maxAttempts`, `baseBackoffMs`, `retryOn`. |
| `defaultFetchRetry` | constant | Default fetch-retry policy (`maxAttempts: 3`). |
| `buildFetchRetrySchedule` | function | Builds the Effect retry `Schedule` that the fetch pipeline uses for a `FetchRetryConfig`. |
| `RetryableErrorKind` | type | The `PageFetchErrorKind` values that `retryOn` accepts. |
| `DomainRetryConfig` | type | In-cycle domain retry: `enabled`, `maxPasses`, `backoffMs`, `retryOn`, `passOverrides`. |
| `DomainRetryPredicate` | type | Conjunctive retry match on `reasons` and `maxPagesAttempted`. |
| `DomainRetryPassOverrides` | type | Options applied only to retry passes. |
| `defaultDomainRetry` | constant | Default domain-retry policy: disabled, one pass. |
| `DomainCompleteReason` | type | Why a domain finished a pass; mirrors `DomainCompleteEvent.reason`. |
| `CrossDomainRedirectConfig` | type | Whether and how far start URLs follow cross-domain redirects. |
| `defaultCrossDomainRedirects` | constant | Default redirect policy: disabled, `maxHops: 3`. |
| `UserAgentStrategy` | type | `static`, `rotating`, or `custom` user-agent selection. |
| `resolveUserAgent` | function | Returns the User-Agent string that a strategy selects for a request. |
| `FileExtensionFilters` | type | Per-category switches for URL filtering by file extension. |
| `TechnicalFilters` | type | Switches for scheme, length, and malformed-URL checks. |
| `StopMode` | type | Behaviour when a stop condition fires: `'drain'`, `'interrupt'`, or `{ kind: 'interrupt', gracePeriodMs }`. |
| `ResolvedStopMode` | type | `StopMode` after defaults are applied. |

### Page data

Full reference: [Page data](page-data.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `PageData` | type | Validated page data that the spider sends to result sinks. |
| `PageDataSchema` | constant | The `Schema.Struct` that defines and validates `PageData`. |

### Scraper

Full reference: [Scraper](scraper.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `ScraperService` | service | Fetches one URL through an HTTP adapter and parses basic page information. |
| `ADAPTER_DNS_SENTINEL` | constant | Marker string in a translated error cause that classifies a custom adapter failure as `dns`. |
| `ADAPTER_CONN_REFUSED_SENTINEL` | constant | Marker string in a translated error cause that classifies a custom adapter failure as `connection_refused`. |

### Robots

Full reference: [Robots](robots.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `RobotsService` | service | Fetches, caches, and applies `robots.txt`; refuses a URL when the rules are unavailable. |
| `RobotsCheck` | type | The verdict for one URL, with its `reason`. |
| `RobotsCheckReason` | type | `'no-rules-published' \| 'allowed-by-rule' \| 'disallowed-by-rule' \| 'robots-unavailable'`. |
| `RobotsRule` | type | One `Allow` or `Disallow` rule. |
| `RobotsRules` | type | The parsed rules for one user agent. |

### Link extractor

Full reference: [Link extractor](link-extractor.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `LinkExtractorService` | service | Extracts and filters links from an HTML document. |
| `LinkExtractorServiceLayer` | layer | Default layer for `LinkExtractorService`. |
| `LinkExtractorServiceInterface` | type | The service's method interface. |
| `LinkExtractorConfig` | type | Link-extraction behaviour. |
| `LinkExtractionResult` | type | The links found in one document. |
| `LinkExtractionError` | class | Tagged error for a failed extraction. |

### Interaction discovery

Full reference: [Interaction discovery](interaction-discovery.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `InteractionDiscoveryService` | service | Drives declared controls on a Playwright page and records the requests that each one reveals. |
| `InteractionDiscoveryServiceLayer` | layer | Default layer for `InteractionDiscoveryService`. |
| `InteractionDiscoveryServiceInterface` | type | The service's method interface. |
| `InteractionControl` | type | One in-place control to drive: `id`, `label`, `selector`. |
| `InteractionSweepOptions` | type | Sweep options, such as `include`, `settleMs`, and `baselineMs`. |
| `InteractionSweepResult` | type | The result of a successful sweep. |
| `RevealedRequest` | type | One observed request and the control that revealed it, if any. |
| `SkippedControl` | type | A control that could not be driven, and why. |
| `InteractionSweepError` | type | Union of every error a sweep can fail with. |
| `NoOracleDeclaredError` | class | No controls were declared. |
| `NoControlsDrivenError` | class | Controls were declared, but none could be driven. |
| `NothingRevealedError` | class | Controls were driven and revealed nothing. |
| `SweepNavigatedAwayError` | class | The page navigated during the sweep, so the measurement is void. |
| `SweepNavigationFailedError` | class | The sweep's own navigation failed. |

### Session validation

Full reference: [Session validation](session-validation.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `SessionValidationService` | service | Proves a session by declared evidence on a validation route, not by redirect. |
| `SessionValidationServiceLayer` | layer | Default layer for `SessionValidationService`. |
| `SessionValidationServiceInterface` | type | The service's method interface. |
| `SessionValidationRequest` | type | What to validate, and where. |
| `SessionValidationResult` | type | The verdict and the evidence it rests on. |
| `SessionValidationReason` | type | Why the verdict holds its value. |
| `ContextEvidence` | type | What each browser context showed on the validation route. |
| `SignedInMarker` | type | What a signed-in page shows that a signed-out page does not. |
| `ValidationRouteUnreachableError` | class | The validation route could not be reached in one of the two contexts. |

### URL deduplication

Full reference: [URL deduplication](url-deduplication.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `UrlDeduplicatorService` | service | Concurrency-safe set of seen URLs with built-in normalisation. |
| `IUrlDeduplicator` | type | The deduplicator's method interface. |
| `DeduplicationStrategy` | type | Normalisation options, such as `wwwHandling`, `protocolHandling`, and trailing-slash handling. |
| `DEFAULT_DEDUPLICATION_STRATEGY` | constant | Default normalisation options. |
| `NormalizedUrl` | type | A normalised URL and its parts. |
| `UrlWithMetadata` | type | A URL with crawl metadata. |
| `parseUrl` | function | Parses a string into a `URL`; fails with `ValidationError` for an invalid URL. |
| `normalizeUrl` | function | Normalises a URL under a strategy; fails with `ValidationError`. |
| `deduplicateUrls` | function | Removes duplicates from a list of `UrlWithMetadata`. |
| `createUrlDeduplicator` | function | Creates a stateful deduplicator for one strategy. |

### Scheduler

Full reference: [Scheduler](scheduler.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `SpiderSchedulerService` | service | Queues requests by priority and holds the state used for persistence. |
| `SpiderStateKey` | class | `Schema.Class` that identifies one crawl session: `id`, `timestamp`, `name`. |
| `PriorityRequest` | class | `Schema.Class` for one queued request with priority and fingerprint. |
| `SpiderState` | class | `Schema.Class` snapshot of a session: key, pending requests, visited fingerprints. |
| `StatePersistence` | type | Interface to save, load, and delete a `SpiderState`. |

### Resumability

Full reference: [Resumability](resumability.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `ResumabilityService` | service | Persists crawl state through a strategy and a storage backend, and restores it. |
| `ResumabilityConfig` | type | Strategy choice and storage backend for `ResumabilityService`. |
| `ResumabilityConfigs` | constant | Factories `file(baseDir, strategy?)`, `redis(client, strategy?, keyPrefix?)`, and `postgres(client, strategy?, config?)`. |
| `createStateOperation` | function | Pairs a `StateDelta` with its resulting `SpiderState`. |
| `FullStatePersistence` | class | Strategy that saves the whole state each time. |
| `DeltaPersistence` | class | Strategy that saves each change as a delta. |
| `HybridPersistence` | class | Strategy that saves deltas and periodic snapshots. |
| `DEFAULT_HYBRID_CONFIG` | constant | Default hybrid settings, for example `snapshotInterval: 1000`. |
| `HybridPersistenceConfig` | type | Snapshot interval, delta limits, compaction, and batching for `HybridPersistence`. |
| `PersistenceStrategy` | type | Interface that every persistence strategy implements. |
| `StateDelta` | class | `Schema.Class` for one state change. |
| `StateOperation` | type | A delta and the state that results from it. |
| `StorageBackend` | type | Interface that every storage backend implements. |
| `StorageCapabilities` | type | What a backend supports, used to choose a strategy. |
| `FileStorageBackend` | class | Storage backend that writes state files under a directory. |
| `PostgresStorageBackend` | class | Storage backend over a caller-supplied PostgreSQL client. |
| `PostgresStorageConfig` | type | Table prefix, schema, and table auto-creation options for `PostgresStorageBackend`. |
| `DatabaseClientInterface` | type | The minimal database client that `PostgresStorageBackend` calls. |
| `ResumabilityError` | class | Tagged error (`_tag: 'PersistenceError'`) for a failed persistence operation. |

### Middleware

Full reference: [Middleware](middleware.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `MiddlewareManager` | service | Runs the middleware pipeline over requests and responses. |
| `RateLimitMiddleware` | service | Middleware that limits requests per domain for polite crawling. |
| `LoggingMiddleware` | service | Middleware that logs requests and responses through the Effect logger. |
| `UserAgentMiddleware` | service | Middleware that sets the `User-Agent` header. |
| `StatsMiddleware` | service | Middleware that counts crawl activity. |
| `SpiderMiddleware` | type | Interface for a custom middleware: request, response, and error hooks. |
| `SpiderRequest` | type | The request value that passes through the pipeline. |
| `SpiderResponse` | type | The response value that passes through the pipeline. |
| `ISpider` | type | Documentation facade for the `SpiderService` interface. |
| `ISpiderScheduler` | type | Documentation facade for the `SpiderSchedulerService` interface. |
| `IMiddlewareManager` | type | Documentation facade for the `MiddlewareManager` interface. |
| `IRateLimitMiddleware` | type | Documentation facade for the rate-limit middleware. |
| `ILoggingMiddleware` | type | Documentation facade for the logging middleware. |
| `IUserAgentMiddleware` | type | Documentation facade for the user-agent middleware. |
| `IStatsMiddleware` | type | Documentation facade for the statistics middleware. |

### Events and logging

Full reference: [Events](events.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `SpiderEventSink` | service | Receives every `SpiderEvent` through `emit`. |
| `SpiderEventSinkNoop` | layer | Default sink that discards every event. |
| `SpiderEventSinkService` | type | The sink interface: `emit(event)`. |
| `SpiderEvent` | type | Union of every domain event; narrow on `_tag`. |
| `SpiderStartEvent` | class | The spider started (`_tag: 'SpiderStart'`). |
| `SpiderCompleteEvent` | class | The spider completed (`_tag: 'SpiderComplete'`). |
| `SpiderErrorEvent` | class | The spider ended with an error (`_tag: 'SpiderError'`). |
| `SpiderStoppedEvent` | class | An external abort stopped the whole spider. |
| `DomainStartEvent` | class | Crawling started for a domain. |
| `DomainCompleteEvent` | class | A domain finished a pass, with `reason` and `cycle`. |
| `DomainRetryScheduledEvent` | class | A residual domain is scheduled for a retry pass. |
| `DomainStoppedEvent` | class | An interrupt stopped a domain early. |
| `PageScrapedEvent` | class | One page was scraped. |
| `RobotsBlockedEvent` | class | A URL was refused before fetch, with the robots `reason`. |
| `StartUrlChosenEvent` | class | A start URL was chosen from the primary and fallback candidates. |
| `StartUrlRedirectedEvent` | class | A start URL followed a cross-domain redirect. |
| `WorkerInterruptedEvent` | class | A stop signal interrupted a worker fiber. |

### HTTP adapter

Full reference: [HTTP adapter](http-adapter.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `HttpAdapter` | type | Pluggable fetcher: one `fetch(request)` method that returns an `Effect`. |
| `HttpAdapterRequest` | type | The request that the spider passes to an adapter. |
| `HttpAdapterResponse` | type | The response that an adapter returns, for every status code. |
| `HttpAdapterError` | type | Structured adapter failure with a `PageFetchErrorKind` `kind`. |
| `HttpAdapterSelector` | type | Function that picks an adapter for each request. |
| `defaultUndiciAdapter` | constant | Built-in adapter over `globalThis.fetch` (Node undici). |

### HTTP client

Full reference: [HTTP client](http-client.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `CookieManager` | service | Key for the shared cookie jar. |
| `CookieManagerLive` | layer | Supplies `CookieManager`; needs nothing. |
| `CookieManagerService` | type | Cookie-jar interface. |
| `makeCookieManager` | function | Returns an `Effect` that builds a `CookieManagerService`. |
| `EnhancedHttpClient` | service | Key for the high-level HTTP client with cookies, form encoding, timeouts, and retry. |
| `EnhancedHttpClientLive` | layer | Supplies `EnhancedHttpClient`; needs `CookieManager`. |
| `EnhancedHttpClientService` | type | HTTP client interface. |
| `makeEnhancedHttpClient` | constant | `Effect` that builds an `EnhancedHttpClientService`; needs `CookieManager`. |
| `HttpRequestOptions` | type | Per-request options for the enhanced client. |
| `HttpResponse` | type | Fully buffered response from the enhanced client. |
| `SessionStore` | service | Key for the in-memory crawl-session store. |
| `SessionStoreLive` | layer | Supplies `SessionStore`; needs `CookieManager`. |
| `SessionStoreService` | type | Session store interface. |
| `makeSessionStore` | constant | `Effect` that builds a `SessionStoreService`; needs `CookieManager`. |
| `Session` | type | One stored session. |
| `Credentials` | type | Credentials for an authentication workflow. |
| `TokenExtractor` | service | Key for token extraction from responses and authenticated requests. |
| `TokenExtractorLive` | layer | Supplies `TokenExtractor`; needs `StateManager` and `EnhancedHttpClient`. |
| `TokenExtractorService` | type | Token extractor interface. |
| `makeTokenExtractor` | constant | `Effect` that builds a `TokenExtractorService`; needs `StateManager` and `EnhancedHttpClient`. |
| `TokenInfo` | type | A token found in a response and the rule that found it. |

### State manager

Full reference: [State manager](state-manager.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `StateManager` | service | Key for workflow-local token and browser-storage state. |
| `StateManagerLive` | layer | Supplies one independent `StateManagerService`. |
| `StateManagerService` | type | State manager interface. |
| `makeStateManager` | function | Returns an `Effect` that builds independent token and storage maps. |
| `Token` | type | One stored credential with optional expiry and scope. |
| `TokenType` | enum | `CSRF = 'csrf'`, `API = 'api'`, `AUTH = 'auth'`, `REFRESH = 'refresh'`. |
| `CSRFTokenNotFoundError` | class | The HTML has no supported CSRF token source. |
| `APITokenNotFoundError` | class | The scripts contain no supported API-token assignment. |
| `TokenNotFoundError` | class | The state holds no token of the requested type. |
| `TokenExpiredError` | class | The stored token is past its expiry. |
| `StorageKeyNotFoundError` | class | The requested browser-storage key is absent. |

### Web scraping engine

Full reference: [Web scraping engine](web-scraping-engine.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `WebScrapingEngine` | service | Key for authenticated scraping over HTTP, cookies, tokens, and stored sessions. |
| `WebScrapingEngineLive` | layer | Supplies `WebScrapingEngine`; needs `EnhancedHttpClient`, `CookieManager`, `SessionStore`, `TokenExtractor`, and `StateManager`. |
| `WebScrapingEngineService` | type | Engine interface. |
| `makeWebScrapingEngine` | constant | `Effect` that builds a `WebScrapingEngineService` from the same five services. |
| `LoginCredentials` | type | Field mapping to submit one login form. |
| `ScrapingSession` | type | Authenticated state derived from one stored session. |
| `LoginError` | class | The login response did not establish a session. |
| `SessionNotValidError` | class | An authenticated request has no current valid session. |
| `SessionLoadError` | class | Session storage did not yield the requested session. |
| `WebScrapingEngineError` | type | Union of the engine's login and session errors. |
| `HttpOperationError` | type | Union of errors for an HTTP operation. |
| `HttpPostOperationError` | type | Union of errors for a POST operation. |

### Browser engine

Full reference: [Browser engine](browser-engine.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `BrowserEngineService` | service | Playwright page lifecycle: launch, navigate, click, fill, scroll, extract. |
| `BrowserEngineLive` | layer | Default `BrowserEngineService` layer. |
| `BrowserEngineWithConfig` | function | Returns a `BrowserEngineService` layer for a `BrowserEngineConfig`. |
| `makeBrowserEngine` | function | Returns an `Effect` that builds a browser engine bound to a config. |
| `withBrowser` | function | Runs an operation against `BrowserEngineService` and calls `close()` afterwards; needs `BrowserEngineService`. |
| `BrowserEngineConfig` | type | Browser and context options. |
| `DEFAULT_BROWSER_ENGINE_CONFIG` | constant | Config used when none is given, for example `headless: true`, `timeout: 30000`. |
| `BrowserEngineServiceInterface` | type | The service's method interface. |
| `PageElement` | type | One element extracted by selector, with text and optional attributes. |

### Worker health

Full reference: [Worker health](worker-health.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `WorkerHealthMonitor` | service | Tracks worker heartbeats and reports stuck workers. `WorkerHealthMonitor.WithThreshold(ms)` returns a layer with a custom threshold. |

### Errors

Full reference: [Errors](errors.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `SpiderError` | type | Generic operation failure. Type only; test with `isSpiderError`. |
| `NetworkError` | class | Transport failure or unsuccessful HTTP status for a URL. |
| `TimeoutError` | class | An operation ran past its timeout. |
| `RobotsTxtError` | class | `/robots.txt` could not be fetched. |
| `ResponseError` | class | A response body could not be read. |
| `ParseError` | class | Input did not match the expected format. |
| `ValidationError` | class | A value breaks a named constraint. |
| `ConfigurationError` | class | Configuration problem with a free-text message. |
| `ConfigError` | class | Invalid value for one named configuration field. |
| `MiddlewareError` | class | Failure inside a middleware phase. |
| `FileSystemError` | class | Failed file-system operation on a path. |
| `PersistenceError` | class | Failed save, load, or delete of stored state. |
| `ContentTypeError` | class | Response content type is not in the accepted list. |
| `RequestAbortError` | class | Request stopped by timeout or cancellation. |
| `AdapterNotInitialisedError` | class | Browser adapter used before setup. |
| `BrowserError` | class | Browser launch, context, or page creation failed. |
| `BrowserCleanupError` | class | A browser or context could not be closed. |
| `PageError` | class | An operation on one browser page failed. |
| `StateError` | class | A state save, load, delete, or update did not complete. |
| `SessionError` | class | An operation against a session failed. |
| `CrawlError` | class | A crawler decision stopped work on one URL. |
| `QueueError` | class | A work-queue operation failed. |
| `AllSpiderErrors` | type | Union of the error classes above, except `RobotsTxtError`. |
| `isSpiderError` | function | Guard for `SpiderError`. |
| `isNetworkError` | function | Guard for `NetworkError \| TimeoutError`. |
| `isBrowserError` | function | Guard for `BrowserError \| PageError`. |

### Effect utilities

Full reference: [Effect utilities](utilities.md).

| Export | Kind | Contract |
| --- | --- | --- |
| `safeJsonParse` | function | Parses JSON into `unknown`; maps a parse failure through `onError`. |
| `toOption` | function | Wraps a nullable value in an `Option` inside an `Effect`; optionally logs an absent value. |
| `fromPromise` | function | Runs a Promise thunk as an `Effect`; maps a rejection through `onError`. |
| `cleanupResources` | function | Runs every cleanup and collects one `Result` per resource. |
| `matchOption` | function | Folds an `Option` with `onNone` and `onSome`. |

## Related

- [Getting started](../tutorials/getting-started.md)
- [Configuration](configuration.md)
- [About the architecture](../explanation/architecture.md)
