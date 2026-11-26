---
title: Spider service and crawl results
doc-type: reference
sources: [src/lib/Spider/Spider.service.ts, src/lib/Spider/Spider.types.ts, src/lib/Spider/Spider.defaults.ts]
---

# Spider service and crawl results

> **TL;DR:** `SpiderService` runs a crawl from one or more start URLs and streams a
> `CrawlResult` for every page attempt into an Effect `Sink`. Each result is either a
> `CrawlResultOk` that carries `PageData` or a `CrawlResultError` that carries a typed
> `PageFetchError`. This page also covers the start-URL, extraction-option and
> structured-data types that `crawl` accepts, and the `SPIDER_DEFAULTS` constants.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `SpiderService`, `CrawlResult`, `SPIDER_DEFAULTS` (values); `CrawlResultOk`, `CrawlResultError`, `CrawlTask`, `StartUrlEntry`, `SpiderLinkExtractionOptions`, `DataExtractionConfig`, `DataExtractionFieldConfig`, `FieldExtractionConfig`, `NestedFieldConfig`, `PageFetchError`, `PageFetchErrorKind` (types) |

`CrawlResultOk` and `CrawlResultError` are exported as types only. Construct neither
yourself; the spider creates them.

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`SpiderService`](#spiderservice) | Service | Runs and resumes crawls |
| [`CrawlResult`](#crawlresult) | Type and guard object | Union of the two result variants, with `isOk` and `isError` |
| [`CrawlResultOk`](#crawlresultok) | Type | A page that was fetched and parsed |
| [`CrawlResultError`](#crawlresulterror) | Type | A page attempt that failed |
| [`PageFetchError`](#pagefetcherror) | Type | Failure details on `CrawlResultError.error` |
| [`PageFetchErrorKind`](#pagefetcherrorkind) | Type | The failure categories |
| [`StartUrlEntry`](#starturlentry) | Type | A start URL with fallbacks and metadata |
| [`SpiderLinkExtractionOptions`](#spiderlinkextractionoptions) | Type | The `options` argument of `crawl` |
| [`DataExtractionConfig`](#dataextractionconfig) | Type | Named fields to extract from a page |
| [`DataExtractionFieldConfig`](#dataextractionfieldconfig) | Type | One field: a selector string or a `FieldExtractionConfig` |
| [`FieldExtractionConfig`](#fieldextractionconfig) | Type | Detailed rules for one field |
| [`NestedFieldConfig`](#nestedfieldconfig) | Type | A sub-field read from each matched element |
| [`CrawlTask`](#crawltask) | Type | One queued URL inside the crawl |
| [`SPIDER_DEFAULTS`](#spider_defaults) | Constant | Operational thresholds and intervals |

## SpiderService

The main crawler service. Its tag key is `'@jambudipa/spider'`.

<!-- snippet-check: skip signature shorthand: the { make } field names an internal value -->
```ts
class SpiderService extends Context.Service<SpiderService>()('@jambudipa/spider', { make }) {
  static readonly layer: Layer.Layer<SpiderService, never, SpiderConfig | SpiderEventSink>
}
```

| Static member | Type | Contract |
| --- | --- | --- |
| `SpiderService.layer` | `Layer.Layer<SpiderService, never, SpiderConfig \| SpiderEventSink>` | Builds the service from the `SpiderConfig` you provide. It already provides `RobotsService`, `ScraperService`, `UrlDeduplicatorService` and `LinkExtractorService`. You must provide `SpiderConfig` (for example `SpiderConfig.layerWith(makeSpiderConfig({...}))`) and a `SpiderEventSink` (for example `SpiderEventSinkNoop`). |
| `SpiderService.make` | `Effect.Effect<…, never, ScraperService \| RobotsService \| LinkExtractorService \| SpiderEventSink>` | Builds the service with `makeSpiderConfig({})`, the default configuration. Use `layer` to supply your own configuration. |

The service captures its configuration when the layer is built. Its methods do not
require `SpiderConfig`.

**Requirements:** `SpiderConfig` and `SpiderEventSink` for `layer`. `resume` also needs
`SpiderSchedulerService` in its own environment.

```ts
import {
  CrawlResult,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
} from '@jambudipa/spider'
import { Effect, Layer, Sink } from 'effect'

const logSink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) console.log(result.pageData.url)
  })
)

const program = Effect.gen(function* () {
  const spider = yield* SpiderService
  const outcome = yield* spider.crawl('https://example.com', logSink)
  console.log(`completed: ${outcome.completed}`)
})

const SpiderLive = SpiderService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      SpiderConfig.layerWith(makeSpiderConfig({ maxPages: 10, maxDepth: 1 })),
      SpiderEventSinkNoop
    )
  )
)

Effect.runPromise(program.pipe(Effect.provide(SpiderLive)))
```

### crawl

Crawls from the given start URLs and feeds every `CrawlResult` into `sink`.

<!-- snippet-check: context
{
  "before": [
    "import { ConfigError, CrawlResult, SpiderLinkExtractionOptions, StartUrlEntry, StateError } from '@jambudipa/spider'",
    "import { Effect, Sink } from 'effect'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
crawl: <A, E, R>(
  startingUrls: string | StartUrlEntry | ReadonlyArray<string | StartUrlEntry>,
  sink: Sink.Sink<A, CrawlResult, E, R>,
  options?: SpiderLinkExtractionOptions
) => Effect.Effect<
  { completed: boolean; totalDomains: number; totalPages: number },
  string | ConfigError | StateError | R,
  never
>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `startingUrls` | `string \| StartUrlEntry \| ReadonlyArray<string \| StartUrlEntry>` | Yes | — | One or more start URLs. A plain string becomes `{ url }`. |
| `sink` | `Sink.Sink<A, CrawlResult, E, R>` | Yes | — | Receives each result. One fiber drives the sink, so its handler never runs concurrently, even across domains. |
| `options` | `SpiderLinkExtractionOptions` | No | — | Link-extraction, data-extraction and stop-signal options. |

Behaviour that the code establishes:

- **Start-URL deduplication.** `crawl` deduplicates the start URLs with
  [`deduplicateUrls`](./url-deduplication.md#deduplicateurls) before it starts. The key
  is the host name, so the crawl keeps one start URL for each domain. With
  `domainEquivalence.wwwHandling: 'ignore'` (the default), `www.example.com` and
  `example.com` count as one domain. With `'strict'`, the key is the full normalised URL.
  Protocols are kept as given, trailing slashes and fragments are ignored, and query
  strings are kept.
- **Fallback probing.** For each entry, the spider probes `url` and then each of
  `fallbackUrls` in order. A probe is a `HEAD` request (a `GET` when the server answers
  `405`) with a 5-second timeout. The first candidate with a 2xx response becomes the
  start URL. When no candidate succeeds, the spider uses `url`. A `StartUrlChosenEvent`
  reports the outcome.
- **Domain restriction.** Each start URL is crawled on its own and is restricted to its
  own domain. When there is more than one start URL and `allowedDomains` or
  `blockedDomains` is set, the spider logs a warning and ignores those two options.
- **Result channel.** `resultChannelCapacity` in the configuration sets the buffer
  between workers and the sink. See [How to apply backpressure](../how-to/backpressure.md).
- **Domain retry.** When `domainRetry` is enabled, `crawl` re-runs the domains that match
  its predicate. See [How to retry failed domains](../how-to/retry-failed-domains.md).

**Returns:** `{ completed, totalDomains, totalPages }` after every domain finishes and the
sink has received every result. `totalDomains` counts the start entries once across retry
passes; `totalPages` counts the pages fetched successfully in every pass. They match
`SpiderCompleteEvent.details`.

**Failures:** fetch failures do not fail the Effect; each one arrives in the sink as a
`CrawlResultError`. The error channel carries the sink's own error type `R` as declared,
and `string`. With `saveState`, the crawl fails with `ConfigError` when `enableResumability`
is off, and with `StateError` (operation `'save'`) when the persistence cannot save.

**Requirements:** none beyond the service itself.

<!-- snippet-check: context
{
  "before": [
    "import { SpiderService } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "import { CrawlResult } from '@jambudipa/spider'",
    "import { Sink } from 'effect'",
    "declare const logSink: Sink.Sink<void, CrawlResult>"
  ]
}
-->
```ts
const multi = Effect.gen(function* () {
  const spider = yield* SpiderService
  yield* spider.crawl(
    [
      'https://example.org',
      { url: 'https://www.example.com', fallbackUrls: ['https://example.com'] },
    ],
    logSink
  )
})
```

### resume

Restarts a saved session and crawls its pending URLs.

<!-- snippet-check: context
{
  "before": [
    "import { ConfigError, CrawlResult, SpiderStateKey, StateError, StatePersistence } from '@jambudipa/spider'",
    "import { Effect, Sink } from 'effect'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
resume: <A, E, R>(
  stateKey: SpiderStateKey,
  resumeSink: Sink.Sink<A, CrawlResult, E, R>,
  persistence?: StatePersistence
) => Effect.Effect<
  {
    completed: boolean
    resumed: boolean
    sessionId: string
    urlsProcessed: number
    totalDomains: number
    totalPages: number
  },
  string | ConfigError | StateError | R,
  never
>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `stateKey` | `SpiderStateKey` | Yes | — | The session to load. `stateKey.id` becomes `sessionId`. |
| `resumeSink` | `Sink.Sink<A, CrawlResult, E, R>` | Yes | — | Receives the results of the resumed crawl. |
| `persistence` | `StatePersistence` | No | — | Where the state was saved, usually the `saveState` target of the original `crawl`. A `FileStorageBackend` fits. |

The method loads the state with `persistence.loadState(stateKey)`. Without `persistence`, it
reads `SpiderSchedulerService.getState()` when a scheduler is provided and its state has the
same key `id`. It then calls `crawl` with the URLs of the state's `pendingRequests`; like any
`crawl`, it keeps one start URL per domain. With `persistence`, that crawl saves progress
under the same key, keeping the saved `visitedFingerprints` and `totalProcessed`.

**Returns:** the `crawl` totals plus `resumed: true`, `sessionId`, and `urlsProcessed`, the
number of pending requests crawled. When none are pending, `crawl` does not run and every
count is `0`.

**Failures:**

| Error | Condition |
| --- | --- |
| `ConfigError` | `enableResumability` is not `true` in the configuration. `field` is `'enableResumability'`. |
| `StateError` | Loading failed, or no state exists for the key: `operation` is `'load'`. Saving progress failed: `operation` is `'save'`. |

**Requirements:** none. `SpiderSchedulerService` is read only when it is provided and `persistence` is not.

<!-- snippet-check: context
{
  "before": [
    "import { CrawlResult } from '@jambudipa/spider'",
    "import { Sink } from 'effect'",
    "declare const logSink: Sink.Sink<void, CrawlResult>"
  ]
}
-->
```ts
import {
  FileStorageBackend,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
  SpiderStateKey,
} from '@jambudipa/spider'
import { Effect, Layer } from 'effect'

const persistence = new FileStorageBackend('./spider-state')
const stateKey = new SpiderStateKey({
  id: 'my-crawl-session',
  timestamp: new Date('2026-01-01'),
  name: 'Example crawl',
})

const resumeProgram = Effect.gen(function* () {
  const spider = yield* SpiderService
  yield* persistence.initialize()
  // The first run: crawl and save progress under stateKey.
  // yield* spider.crawl(urls, logSink, { saveState: { key: stateKey, persistence } })
  // After a stop: crawl only what is still pending.
  return yield* spider.resume(stateKey, logSink, persistence)
}).pipe(
  Effect.provide(
    SpiderService.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          SpiderConfig.layerWith(makeSpiderConfig({ enableResumability: true })),
          SpiderEventSinkNoop
        )
      )
    )
  )
)
```

See [How to build resumable operations](../how-to/resumable-operations.md) and the
[resumability reference](./resumability.md).

### crawlSingle

The service shape also exposes `crawlSingle`, the per-domain step that `crawl` calls for
each resolved start URL. Its signature takes the internal result queue and pass state:

<!-- snippet-check: context
{
  "before": [
    "import { CrawlResult, DomainCompleteEvent, SpiderConfigService, SpiderLinkExtractionOptions } from '@jambudipa/spider'",
    "import { Cause, Effect, HashMap, MutableRef, Option, Queue } from 'effect'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
crawlSingle: (
  urlString: string,
  resultChannel: Queue.Queue<CrawlResult, Cause.Done>,
  options?: SpiderLinkExtractionOptions,
  initialMetadata?: Record<string, unknown>,
  restrictToStartingDomain?: boolean,
  uaCache?: MutableRef.MutableRef<HashMap.HashMap<string, string>>,
  originalStartUrl?: string,
  cycle?: number,
  activeConfig?: SpiderConfigService,
  crawlPagesScraped?: MutableRef.MutableRef<number>
) => Effect.Effect<
  {
    completed: boolean
    pagesScraped: number
    domain: string
    completionSummary: Option.Option<{
      readonly reason: DomainCompleteEvent['reason']
      readonly pagesAttempted: number
    }>
  },
  string,
  never
>
```

Use `crawl` instead. `crawl` supplies the result queue, start-URL probing, the sink
fiber and the domain-retry loop that `crawlSingle` does not.

## CrawlResult

The value that `crawl` sends to the sink for each page attempt.

<!-- snippet-check: context
{
  "before": [
    "import { CrawlResultError, CrawlResultOk } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
type CrawlResult = CrawlResultOk | CrawlResultError

const CrawlResult: {
  readonly isOk: (result: CrawlResult) => result is CrawlResultOk
  readonly isError: (result: CrawlResult) => result is CrawlResultError
}
```

| Guard | True when |
| --- | --- |
| `CrawlResult.isOk(result)` | `result._tag === 'ok'` |
| `CrawlResult.isError(result)` | `result._tag === 'error'` |

Narrow a result with a guard, or switch on `_tag`, before you read `pageData` or `error`.

```ts
import { CrawlResult } from '@jambudipa/spider'
import { Effect, Sink } from 'effect'

const logSink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) {
      console.log(`${result.pageData.statusCode} ${result.pageData.url}`)
    } else if (CrawlResult.isError(result)) {
      console.log(`${result.error.kind} ${result.url}`)
    }
  })
)
```

## CrawlResultOk

A page that the spider fetched and parsed. It is a `Data.TaggedClass` with `_tag: 'ok'`.

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'ok'` | Discriminant. |
| `pageData` | [`PageData`](./page-data.md) | The fetched page, with `extractedData` when the task had a data-extraction configuration. |
| `depth` | `number` | Hops from the start URL. The start URL has depth `0`. |
| `timestamp` | `Date` | When the result was produced. |
| `metadata` | `Record<string, unknown>` (optional) | The `metadata` of the start entry. Links found on a page inherit it. |

A page with an HTTP 4xx or 5xx status can arrive as a `CrawlResultOk` when the HTTP
adapter returns the response as a success, as the default adapter does. Read
`pageData.statusCode`.

```ts
import type { CrawlResultOk } from '@jambudipa/spider'

const describeOk = (result: CrawlResultOk): string =>
  `${result.pageData.title ?? '(untitled)'} at depth ${result.depth}`
```

## CrawlResultError

A page attempt that failed. It is a `Data.TaggedClass` with `_tag: 'error'`.

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'error'` | Discriminant. |
| `url` | `string` | The URL that failed. |
| `depth` | `number` | Hops from the start URL. |
| `timestamp` | `Date` | When the result was produced. |
| `metadata` | `Record<string, unknown>` (optional) | The `metadata` of the start entry. |
| `error` | [`PageFetchError`](#pagefetcherror) | The failure category and details. |

```ts
import type { CrawlResultError } from '@jambudipa/spider'

const describeError = (result: CrawlResultError): string =>
  `${result.url} failed after ${result.error.attemptsMade} attempt(s): ${result.error.message}`
```

## PageFetchError

The failure details on `CrawlResultError.error`.

<!-- snippet-check: context
{
  "before": [
    "import { PageFetchErrorKind } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface PageFetchError {
  readonly kind: PageFetchErrorKind
  readonly durationMs: number
  readonly statusCode?: number
  readonly message: string
  readonly attemptsMade: number
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `kind` | [`PageFetchErrorKind`](#pagefetcherrorkind) | The failure category. `fetchRetry.retryOn` matches these values. |
| `durationMs` | `number` | Elapsed time of the failed request path, in milliseconds. |
| `statusCode` | `number` (optional) | The HTTP status, present when an HTTP response caused the failure. |
| `message` | `string` | The source error message, for diagnostics. |
| `attemptsMade` | `number` | Requests attempted, including the first. Always at least `1`. |

```ts
import type { PageFetchError } from '@jambudipa/spider'

const isRetryWorthy = (error: PageFetchError): boolean =>
  error.kind === 'timeout' || error.kind === 'http_5xx' || error.kind === 'http_429'
```

## PageFetchErrorKind

The finite set of failure categories.

```ts
type PageFetchErrorKind =
  | 'timeout'
  | 'dns'
  | 'http_4xx'
  | 'http_429'
  | 'http_5xx'
  | 'connection_refused'
  | 'other'
```

| Value | Assigned when |
| --- | --- |
| `'timeout'` | The request timed out or was aborted. |
| `'dns'` | The host name did not resolve (`ENOTFOUND`, `ENONAME`, `WSAHOST_NOT_FOUND`, `getaddrinfo`, or an adapter `dns` failure). |
| `'http_4xx'` | A network error carried a status from 400 to 499, except 429. |
| `'http_429'` | A network error carried status 429. |
| `'http_5xx'` | A network error carried a status of 500 or more. |
| `'connection_refused'` | The connection was refused (`ECONNREFUSED`, or an adapter `connection_refused` failure). |
| `'other'` | Any other failure, including a content type that is not text, and a defect inside the `HttpAdapter`. |

```ts
import type { PageFetchErrorKind } from '@jambudipa/spider'

const label = (kind: PageFetchErrorKind): string => {
  switch (kind) {
    case 'timeout': return 'timed out'
    case 'dns': return 'DNS lookup failed'
    case 'http_4xx': return 'client error'
    case 'http_429': return 'rate limited'
    case 'http_5xx': return 'server error'
    case 'connection_refused': return 'connection refused'
    case 'other': return 'other failure'
  }
}
```

## StartUrlEntry

A start URL with optional fallbacks and caller metadata. `crawl` turns a plain string
into `{ url }`.

```ts
interface StartUrlEntry {
  readonly url: string
  readonly fallbackUrls?: ReadonlyArray<string>
  readonly metadata?: Record<string, unknown>
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `url` | `string` | Yes | The primary URL. It is probed first and is the start URL when no candidate answers. |
| `fallbackUrls` | `ReadonlyArray<string>` | No | Alternatives, probed in order after `url`. |
| `metadata` | `Record<string, unknown>` | No | Caller data. It appears on every `CrawlResult` of this entry. |

When the same `url` appears more than once, `crawl` keeps the entry with the most
`fallbackUrls`.

```ts
import type { StartUrlEntry } from '@jambudipa/spider'

const entries: ReadonlyArray<string | StartUrlEntry> = [
  'https://example.org',
  {
    url: 'https://www.example.com',
    fallbackUrls: ['https://example.com', 'http://example.com'],
    metadata: { customerId: 'c-42' },
  },
]
```

## SpiderLinkExtractionOptions

The optional third argument of `crawl`.

<!-- snippet-check: context
{
  "before": [
    "import { DataExtractionConfig, LinkExtractorConfig, SpiderStateKey, StatePersistence } from '@jambudipa/spider'",
    "import { Deferred } from 'effect'"
  ]
}
-->
```ts
interface SpiderLinkExtractionOptions {
  readonly linkExtractorConfig?: LinkExtractorConfig
  readonly extractData?: DataExtractionConfig
  readonly externalStopSignal?: Deferred.Deferred<void>
  readonly saveState?: {
    readonly key: SpiderStateKey
    readonly persistence: StatePersistence
  }
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `linkExtractorConfig` | `LinkExtractorConfig` | No | `{}` | Passed to `LinkExtractorService.extractLinks` for every page. See the [link extractor reference](./link-extractor.md). |
| `extractData` | [`DataExtractionConfig`](#dataextractionconfig) | No | — | Applied to every page of the crawl: the start URLs and every page found through their links. The result goes into `pageData.extractedData`. |
| `externalStopSignal` | `Deferred.Deferred<void>` | No | — | Resolve it to stop the crawl early. It has an effect only when the configuration sets `stopMode` to `'interrupt'`. The spider then emits `SpiderStoppedEvent` with `reason: 'external_abort'`. |
| `saveState` | `{ key: SpiderStateKey; persistence: StatePersistence }` | No | — | Saves progress under `key`. Requires `enableResumability: true`. The crawl saves every start URL as a pending request with fingerprint `<url>:0`, then saves again each time a start URL's site finishes, moving it to `visitedFingerprints` and adding one to `totalProcessed`. Pass the same `key` and `persistence` to `resume`. |

<!-- snippet-check: context
{
  "before": [
    "import { Sink } from 'effect'",
    "declare const logSink: Sink.Sink<void, CrawlResult>"
  ]
}
-->
```ts
import { CrawlResult, SpiderService, type SpiderLinkExtractionOptions } from '@jambudipa/spider'
import { Deferred, Effect, Fiber } from 'effect'

const withOptions = Effect.gen(function* () {
  const spider = yield* SpiderService
  const options: SpiderLinkExtractionOptions = {
    linkExtractorConfig: { restrictCss: ['main a'] },
    extractData: { heading: 'h1' },
  }
  yield* spider.crawl('https://example.com', logSink, options)
})

const withStop = Effect.gen(function* () {
  const spider = yield* SpiderService
  const stopSignal = yield* Deferred.make<void>()
  const fiber = yield* Effect.forkChild(
    spider.crawl('https://example.com', logSink, { externalStopSignal: stopSignal })
  )
  yield* Effect.sleep('30 seconds')
  yield* Deferred.succeed(stopSignal, undefined)
  return yield* Fiber.join(fiber)
})
```

See [How to stop a crawl early](../how-to/stop-a-crawl-early.md).

## DataExtractionConfig

A map from output field name to extraction rule.

<!-- snippet-check: context
{
  "before": [
    "import { DataExtractionFieldConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
type DataExtractionConfig = Record<string, DataExtractionFieldConfig>
```

Each key becomes a key of `pageData.extractedData`. The value depends on the rule:

| Rule | Value in `extractedData` |
| --- | --- |
| A selector string | The trimmed text of all matches, or `undefined` when the text is empty. |
| `{ selector, exists: true }` | `true` when at least one element matches, otherwise `false`. |
| `{ selector, multiple: true }` | An array with one item for each matched element, or `undefined` when nothing matches. Each item is the trimmed text, the `attribute` value, or an object of `fields`. |
| `{ selector, attribute }` | The attribute of the first match, or `undefined`. |
| `{ selector }` | The trimmed text of all matches, or `undefined` when the text is empty. |

`exists` takes precedence over `multiple`, and `multiple` takes precedence over the
single-value rules.

```ts
import type { DataExtractionConfig } from '@jambudipa/spider'

const extractData: DataExtractionConfig = {
  heading: 'h1',
  description: { selector: 'meta[name="description"]', attribute: 'content' },
  hasCookieBanner: { selector: '#cookie-banner', exists: true },
  products: {
    selector: '.product',
    multiple: true,
    fields: { name: { selector: 'h2' }, link: { selector: 'a', attribute: 'href' } },
  },
}
```

See [How to extract data](../how-to/data-extraction.md).

## DataExtractionFieldConfig

One rule in a `DataExtractionConfig`: a CSS selector string, or a detailed rule.

<!-- snippet-check: context
{
  "before": [
    "import { FieldExtractionConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
type DataExtractionFieldConfig = string | FieldExtractionConfig
```

```ts
import type { DataExtractionFieldConfig } from '@jambudipa/spider'

const headingField: DataExtractionFieldConfig = 'h1'
```

## FieldExtractionConfig

The detailed form of one extraction rule.

<!-- snippet-check: context
{
  "before": [
    "import { NestedFieldConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface FieldExtractionConfig {
  readonly selector: string
  readonly text?: boolean
  readonly attribute?: string
  readonly multiple?: boolean
  readonly exists?: boolean
  readonly fields?: Record<string, NestedFieldConfig>
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `selector` | `string` | Yes | — | CSS selector for the elements. |
| `text` | `boolean` | No | `true` (documented) | Declared on the type. The extractor reads text whenever `attribute` is absent, whatever this value is. |
| `attribute` | `string` | No | — | Read this attribute instead of the text. |
| `multiple` | `boolean` | No | — | Return one value for each matched element. |
| `exists` | `boolean` | No | — | Return whether any element matches. |
| `fields` | `Record<string, NestedFieldConfig>` | No | — | With `multiple`, return an object of these sub-fields for each element. |

```ts
import type { FieldExtractionConfig } from '@jambudipa/spider'

const products: FieldExtractionConfig = {
  selector: '.product',
  multiple: true,
  fields: { name: { selector: 'h2' }, price: { selector: '.price' } },
}
```

## NestedFieldConfig

A sub-field read inside each element that a `multiple` rule matches.

```ts
interface NestedFieldConfig {
  readonly selector: string
  readonly attribute?: string
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `selector` | `string` | Yes | CSS selector, searched inside the matched element. |
| `attribute` | `string` | No | Read this attribute of the first match. Without it, the value is the trimmed text of all matches. |

```ts
import type { NestedFieldConfig } from '@jambudipa/spider'

const linkField: NestedFieldConfig = { selector: 'a', attribute: 'href' }
```

## CrawlTask

One URL in a domain's queue. The spider creates tasks; the type is exported for
callers that model the same shape.

<!-- snippet-check: context
{
  "before": [
    "import { DataExtractionConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface CrawlTask {
  url: string
  depth: number
  fromUrl?: string
  metadata?: Record<string, unknown>
  extractData?: DataExtractionConfig
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `url` | `string` | Yes | The URL to fetch. |
| `depth` | `number` | Yes | Hops from the start URL. The start URL has `0`; a discovered link has its page's depth plus one. |
| `fromUrl` | `string` | No | The page on which the URL was found. |
| `metadata` | `Record<string, unknown>` | No | Copied to the result. |
| `extractData` | `DataExtractionConfig` | No | Extraction rules for this task. |

```ts
import type { CrawlTask } from '@jambudipa/spider'

const task: CrawlTask = {
  url: 'https://example.com/about',
  depth: 1,
  fromUrl: 'https://example.com/',
}
```

## SPIDER_DEFAULTS

A frozen object of operational thresholds and intervals.

| Key | Value | Contract |
| --- | --- | --- |
| `STALE_WORKER_THRESHOLD_MS` | `300_000` | Milliseconds after which a worker counts as stale. Override with `staleWorkerThresholdMs`. |
| `STALE_WORKER_CHECK_INTERVAL_MS` | `15_000` | Milliseconds between stale-worker scans. Override with `staleWorkerCheckIntervalMs`. |
| `HEALTH_CHECK_INTERVAL` | `'15 seconds'` | Deprecated. The string form of the check interval; use `STALE_WORKER_CHECK_INTERVAL_MS`. |
| `MEMORY_THRESHOLD_BYTES` | `1073741824` (1 GiB) | Memory use above which the spider logs warnings. |
| `QUEUE_SIZE_THRESHOLD` | `10_000` | Queue size above which the spider logs warnings. |
| `TASK_ACQUISITION_TIMEOUT` | `'10 seconds'` | Timeout for taking a task from the queue. |
| `FAILURE_DETECTOR_INTERVAL` | `'30 seconds'` | Interval for domain failure checks. |

The string values are literal types (`as const`).

```ts
import { makeSpiderConfig, SPIDER_DEFAULTS } from '@jambudipa/spider'

const config = makeSpiderConfig({
  staleWorkerThresholdMs: SPIDER_DEFAULTS.STALE_WORKER_THRESHOLD_MS * 2,
})
```

See [How to tune worker health](../how-to/tune-worker-health.md) and the
[worker health reference](./worker-health.md).

## Related

- [Configuration reference](./configuration.md)
- [Events reference](./events.md)
- [Page data reference](./page-data.md)
- [Getting started](../tutorials/getting-started.md)
- [Architecture](../explanation/architecture.md)
- [Retry layers](../explanation/retry-layers.md)
