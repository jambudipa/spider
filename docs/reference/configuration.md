---
title: Configuration
doc-type: reference
sources: [src/lib/Config/SpiderConfig.service.ts, src/lib/Spider/Spider.defaults.ts]
---

# Configuration

> **TL;DR:** `makeSpiderConfig(options)` merges your overrides into the spider defaults,
> validates them, and returns a `SpiderConfigService`. Provide it to `SpiderService` with
> `SpiderConfig.layerWith(options)`, or use `SpiderConfig.layer` for the defaults. This page
> lists every option, its default, its validation rule, and every supporting type, default
> value, and helper that the configuration module exports.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | Values: `SpiderConfig`, `makeSpiderConfig`, `buildFetchRetrySchedule`, `resolveUserAgent`, `defaultDomainEquivalence`, `defaultFetchRetry`, `defaultDomainRetry`, `defaultCrossDomainRedirects` |
| `@jambudipa/spider` (type-only) | `SpiderConfigOptions`, `SpiderConfigService`, `FileExtensionFilters`, `TechnicalFilters`, `DomainEquivalenceConfig`, `FetchRetryConfig`, `RetryableErrorKind`, `DomainRetryConfig`, `DomainRetryPredicate`, `DomainRetryPassOverrides`, `DomainCompleteReason`, `CrossDomainRedirectConfig`, `UserAgentStrategy`, `StopMode`, `ResolvedStopMode` |

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`makeSpiderConfig`](#makespiderconfig) | function | Build and validate a configuration |
| [`SpiderConfig`](#spiderconfig) | service tag and layers | Provide the configuration to Effect programs |
| [`SpiderConfigService`](#spiderconfigservice) | interface | The accessor methods that the spider reads |
| [`SpiderConfigOptions`](#spiderconfigoptions) | interface | Every option and its default |
| [`FileExtensionFilters`](#fileextensionfilters) | interface | File-extension categories to skip |
| [`TechnicalFilters`](#technicalfilters) | interface | Scheme, length, and malformed-URL checks |
| [`DomainEquivalenceConfig`](#domainequivalenceconfig) / [`defaultDomainEquivalence`](#defaultdomainequivalence) | interface / value | Hostname comparison rules |
| [`FetchRetryConfig`](#fetchretryconfig) / [`defaultFetchRetry`](#defaultfetchretry) | interface / value | Per-fetch retry policy |
| [`RetryableErrorKind`](#retryableerrorkind) | type | Error kinds that a retry policy can name |
| [`buildFetchRetrySchedule`](#buildfetchretryschedule) | function | The `Schedule` built from a `FetchRetryConfig` |
| [`DomainRetryConfig`](#domainretryconfig) / [`defaultDomainRetry`](#defaultdomainretry) | interface / value | Multi-pass retry of whole domains |
| [`DomainRetryPredicate`](#domainretrypredicate) | interface | Which domain outcomes a retry pass repeats |
| [`DomainRetryPassOverrides`](#domainretrypassoverrides) | interface | Settings that apply to retry passes only |
| [`DomainCompleteReason`](#domaincompletereason) | type | Why a domain finished a pass |
| [`CrossDomainRedirectConfig`](#crossdomainredirectconfig) / [`defaultCrossDomainRedirects`](#defaultcrossdomainredirects) | interface / value | Start-URL redirects to another host |
| [`UserAgentStrategy`](#useragentstrategy) | type | Static, rotating, or custom user agents |
| [`resolveUserAgent`](#resolveuseragent) | function | Pick the user agent for one domain |
| [`StopMode`](#stopmode) / [`ResolvedStopMode`](#resolvedstopmode) | type / interface | Drain or interrupt when a stop condition fires |

## makeSpiderConfig

Builds a complete configuration from caller overrides and the spider defaults, validates
it, and returns a `SpiderConfigService`.

<!-- snippet-check: context
{
  "before": [
    "import { SpiderConfigOptions, SpiderConfigService } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeSpiderConfig: (
  options?: Partial<SpiderConfigOptions>
) => SpiderConfigService
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `options` | `Partial<SpiderConfigOptions>` | No | `{}` | Overrides. Omitted keys take the defaults listed under [`SpiderConfigOptions`](#spiderconfigoptions). |

**Merge rules:**

- Top-level keys replace the default value wholesale.
- `fileExtensionFilters` and `technicalFilters` merge field by field into their defaults.
- `fetchRetry`, `domainRetry`, `domainEquivalence`, and `crossDomainRedirects` do not merge.
  When you set one, you supply the whole object.

**Returns:** a `SpiderConfigService`. Every accessor returns an `Effect` that cannot fail.

**Failures:** the function throws `ConfigError` synchronously. It does not return a failed
`Effect`. Call it at the configuration boundary, before the Effect program runs. Each
`ConfigError` carries `field`, `value`, and `reason`.

| `field` | Rejected when |
| --- | --- |
| `fetchRetry.maxAttempts` | not an integer, or less than 1 |
| `domainRetry.maxPasses` | not an integer, or less than 1 |
| `domainRetry.maxPasses` | less than 2 while `domainRetry.enabled` is `true` |
| `domainRetry.backoffMs` | not a finite number, or less than 0 |
| `domainRetry.retryOn.reasons` | not an array, or empty |
| `domainRetry.retryOn.maxPagesAttempted` | not a number, `NaN`, or less than 0 (`Infinity` is accepted) |
| `domainRetry.passOverrides.fetchRetry.maxAttempts` | set, and not an integer of at least 1 |
| `domainRetry.passOverrides.fetchRetry.baseBackoffMs` | set, and not a finite number of at least 0 |
| `staleWorkerThresholdMs` | set, and not an integer from 1 to 2 147 483 647 |
| `staleWorkerCheckIntervalMs` | set, and not an integer from 1 to 2 147 483 647 |
| `workerHeartbeatMode` | set, and not `'per-iteration'` or `'per-attempt'` |
| `resultChannelCapacity` | present as a key (including an explicit `null` or `undefined`), and not `'unbounded'` or an integer from 1 to 1 000 000 |

No other option is validated at construction.

```ts
import { ConfigError, makeSpiderConfig } from '@jambudipa/spider'

try {
  makeSpiderConfig({
    fetchRetry: { maxAttempts: 0, baseBackoffMs: 1000, retryOn: ['timeout'] },
  })
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(`${error.field}: ${error.reason}`)
  }
}
```

## SpiderConfig

The service tag through which `SpiderService` and other services read the configuration.
Its key is `'@jambudipa/spiderConfig'`, and its service shape is
[`SpiderConfigService`](#spiderconfigservice).

<!-- snippet-check: skip signature shorthand: abbreviated Context.Service header without the service key -->
```ts
class SpiderConfig extends Context.Service<SpiderConfig, SpiderConfigService>() {
  static readonly make: Effect.Effect<SpiderConfigService>
  static readonly layer: Layer.Layer<SpiderConfig>
  static layerWith: (
    config: Partial<SpiderConfigOptions> | SpiderConfigService
  ) => Layer.Layer<SpiderConfig>
}
```

| Member | Contract |
| --- | --- |
| `make` | Builds `makeSpiderConfig({})`, the default configuration. |
| `layer` | Provides the default configuration. |
| `layerWith(config)` | Provides a custom configuration. A value with a `getOptions` member is used as a ready `SpiderConfigService`. Any other value passes to `makeSpiderConfig`. |

**Failures:** `layerWith` calls `makeSpiderConfig` when you call `layerWith`, not when the
layer is built. An invalid option therefore throws `ConfigError` at that call.

```ts
import { SpiderConfig, SpiderEventSinkNoop, SpiderService } from '@jambudipa/spider'
import { Layer } from 'effect'

const SpiderLive = SpiderService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      SpiderConfig.layerWith({ maxPages: 20, maxDepth: 2 }),
      SpiderEventSinkNoop,
    ),
  ),
)
```

## SpiderConfigService

The service shape that `makeSpiderConfig` returns and `SpiderConfig` provides. Every
method returns an `Effect` with no error and no requirements.

| Method | Returns | Contract |
| --- | --- | --- |
| `getOptions()` | `SpiderConfigOptions` | The merged options. Optional nested objects that you omitted stay `undefined` here; the dedicated getters apply their defaults. |
| `shouldFollowUrl(url, fromUrl?, restrictToStartingDomain?)` | `{ follow: boolean; reason?: string }` | Applies the URL rules listed under [URL rule order](#url-rule-order). `reason` is set when `follow` is `false`. |
| `getUserAgent()` | `string` | The `userAgent` option. It ignores `userAgentStrategy`. |
| `getRequestDelay()` | `number` | `requestDelayMs`. |
| `getMaxRobotsCrawlDelay()` | `number` | `maxRobotsCrawlDelayMs`. |
| `shouldIgnoreRobotsTxt()` | `boolean` | `ignoreRobotsTxt`. |
| `getMaxConcurrentWorkers()` | `number` | `maxConcurrentWorkers`. |
| `getMaxDepth()` | `number \| undefined` | `maxDepth`. |
| `getMaxPages()` | `number \| undefined` | `maxPages`. |
| `shouldFollowRedirects()` | `boolean` | `followRedirects`. |
| `shouldRespectNoFollow()` | `boolean` | `respectNoFollow`. |
| `getSkipFileExtensions()` | `string[]` | The extensions the URL filter skips: the `skipFileExtensions` option when set, otherwise the list built from `fileExtensionFilters`. |
| `shouldNormalizeUrlsForDeduplication()` | `boolean` | `normalizeUrlsForDeduplication`. |
| `getConcurrency()` | `number \| 'unbounded' \| 'inherit'` | `concurrency`. |
| `getResultChannelCapacity()` | `number \| 'unbounded'` | `resultChannelCapacity`. |
| `isResumabilityEnabled()` | `boolean` | `enableResumability`. |
| `getFetchRetry()` | `FetchRetryConfig` | `fetchRetry`, or `defaultFetchRetry`. |
| `getDomainRetry()` | `DomainRetryConfig` | `domainRetry`, or `defaultDomainRetry`. |
| `getDomainEquivalence()` | `DomainEquivalenceConfig` | `domainEquivalence`, or `defaultDomainEquivalence`. |
| `getCrossDomainRedirects()` | `CrossDomainRedirectConfig` | `crossDomainRedirects`, or `defaultCrossDomainRedirects`. |
| `getStopMode()` | `ResolvedStopMode` | `stopMode` with its defaults applied. |
| `getStaleWorkerThreshold()` | `number` | `staleWorkerThresholdMs`, or `300_000`. |
| `getWorkerHeartbeatMode()` | `'per-iteration' \| 'per-attempt'` | `workerHeartbeatMode`, or `'per-iteration'`. |
| `getStaleWorkerCheckInterval()` | `number` | `staleWorkerCheckIntervalMs`, or `15_000`. |
| `getHttpAdapter()` | `HttpAdapter \| HttpAdapterSelector \| undefined` | `httpAdapter`. `undefined` means the spider uses `defaultUndiciAdapter`. |

```ts
import { SpiderConfig } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const config = yield* SpiderConfig
  const verdict = yield* config.shouldFollowUrl('https://example.com/report.zip')
  console.log(verdict) // { follow: false, reason: 'Filtered archive file extension' }
})

Effect.runPromise(program.pipe(Effect.provide(SpiderConfig.layer)))
```

### URL rule order

`shouldFollowUrl` checks the rules in this order and returns at the first refusal:

1. **Starting domain.** When `restrictToStartingDomain` is a parseable URL, the hostname must
   match it under [`domainEquivalence`](#domainequivalenceconfig). The protocol must be in
   `allowedProtocols`. Under `protocolHandling: 'strict'`, the protocol must also equal the
   starting URL's protocol.
2. **Length.** When `technicalFilters.filterLongUrls` is `true`, the URL must not be longer
   than `technicalFilters.maxUrlLength`.
3. **Scheme.** When `technicalFilters.filterUnsupportedSchemes` is `true`, the protocol must be
   in `allowedProtocols`.
4. **Allowlist.** When `allowedDomains` is non-empty, the hostname must equal an entry or end
   with `.` plus an entry.
5. **Blocklist.** When `blockedDomains` is non-empty, the hostname must not equal an entry or
   end with `.` plus an entry.
6. **Custom filters.** The URL must not match any pattern in `customUrlFilters`.
7. **Fragment.** When `fromUrl` is given, a URL with a fragment and the same host, path, and
   query as `fromUrl` is refused.
8. **Extension.** The lower-cased path must not end with a skipped extension.

A URL that cannot be parsed is refused with `Malformed URL: …` when
`technicalFilters.filterMalformedUrls` is `true`. Otherwise it is followed.

## SpiderConfigOptions

The full option set. `makeSpiderConfig` accepts `Partial<SpiderConfigOptions>`, so every key
is optional at the call site.

### Crawl scope

| Option | Type | Default | Contract |
| --- | --- | --- | --- |
| `maxDepth` | `number` | unset (unlimited) | Link hops from a start URL. Links on a page are queued only while the page's depth is below `maxDepth`. `0` crawls the start URLs only. A negative or non-integer value throws `ConfigError`. |
| `maxPages` | `number` | unset (unlimited) | Page cap for each domain. With [`domainRetry`](#domainretryconfig), each pass gets the full cap. A value below `1` or a non-integer throws `ConfigError`. |
| `allowedDomains` | `string[]` | unset | When non-empty, only these hostnames and their subdomains are followed. |
| `blockedDomains` | `string[]` | unset | These hostnames and their subdomains are never followed. |
| `allowedProtocols` | `string[]` | `['http:', 'https:', 'file:', 'ftp:']` | Permitted URL protocols, with the trailing colon. |
| `customUrlFilters` | `RegExp[]` | unset | A URL that matches any pattern is not followed. |
| `fileExtensionFilters` | [`FileExtensionFilters`](#fileextensionfilters) | every category `true` | File-extension categories to skip. Merges field by field. |
| `skipFileExtensions` | `string[]` | unset | Explicit extensions to skip, such as `'.pdf'`. When set, it replaces `fileExtensionFilters` completely. |
| `technicalFilters` | [`TechnicalFilters`](#technicalfilters) | every check on, `maxUrlLength: 2083` | Scheme, length, and malformed-URL checks. Merges field by field. |
| `domainEquivalence` | [`DomainEquivalenceConfig`](#domainequivalenceconfig) | `defaultDomainEquivalence` | How hostnames compare against the starting domain. |
| `crossDomainRedirects` | [`CrossDomainRedirectConfig`](#crossdomainredirectconfig) | `defaultCrossDomainRedirects` | Whether a start URL that redirects to another host moves the domain restriction. |
| `normalizeUrlsForDeduplication` | `boolean` | `true` | Normalise URLs before the duplicate check: remove trailing slashes, fragments, and default ports, and sort query parameters. |
| `ignoreRobotsTxt` | `boolean` | `false` | Skip all `robots.txt` checks. See [robots](./robots.md). |
| `respectNoFollow` | `boolean` | `true` | When `true`, the crawl does not queue an `<a>` whose `rel` contains `nofollow`, and queues no link from a page whose `<meta name="robots">` contains `nofollow`. The page itself is still fetched and delivered. |
| `followRedirects` | `boolean` | `true` | Passed to the `HttpAdapter` as `request.followRedirects`. When `false`, the default adapter does not follow a redirect: the 3xx response is the page, and the crawl does not fetch its `Location`. |

### Rate and concurrency

| Option | Type | Default | Contract |
| --- | --- | --- | --- |
| `maxConcurrentWorkers` | `number` | `5` | Worker fibres started for each domain. |
| `concurrency` | `number \| 'unbounded' \| 'inherit'` | `4` | How many start URLs (domains) crawl at once. |
| `requestDelayMs` | `number` | `1000` | Sleep in milliseconds before each fetch. |
| `maxRobotsCrawlDelayMs` | `number` | `2000` | Upper bound in milliseconds on a `robots.txt` `Crawl-delay`. A longer published delay is capped to this value. |
| `resultChannelCapacity` | `number \| 'unbounded'` | `'unbounded'` | Buffered `CrawlResult` slots between workers and your sink. A number from 1 to 1 000 000 makes workers wait when the buffer is full. See [backpressure](../how-to/backpressure.md). |

### Requests

| Option | Type | Default | Contract |
| --- | --- | --- | --- |
| `userAgent` | `string` | `'JambudipaSpider/1.0'` | User agent for every request when `userAgentStrategy` is unset. |
| `userAgentStrategy` | [`UserAgentStrategy`](#useragentstrategy) | unset | When set, it replaces `userAgent`. Unset is the same as `{ kind: 'static', userAgent }`. |
| `fetchRetry` | [`FetchRetryConfig`](#fetchretryconfig) | `defaultFetchRetry` | Retry policy for each page fetch. |
| `httpAdapter` | `HttpAdapter \| HttpAdapterSelector` | unset | The fetcher for every page, or a function that picks one for each request. Unset uses `defaultUndiciAdapter`. See [HTTP adapter](./http-adapter.md). |
| `middleware` | `ReadonlyArray<SpiderMiddleware>` | unset | Run around every page fetch: `processRequest` before it (its headers reach the adapter; `User-Agent` stays the resolved user agent), `processResponse` on the parsed page, `processException` after the last failed attempt. A recovery becomes the page. A failing hook is a fetch failure. Each retry attempt runs `processRequest` again. See [middleware](./middleware.md). |

### Retry, stop, and resumption

| Option | Type | Default | Contract |
| --- | --- | --- | --- |
| `domainRetry` | [`DomainRetryConfig`](#domainretryconfig) | `defaultDomainRetry` (disabled) | Re-run domains that failed a pass. |
| `stopMode` | [`StopMode`](#stopmode) | `'drain'` | What happens to in-flight fetches when a stop condition fires. |
| `enableResumability` | `boolean` | `false` | Allows `crawl`'s `saveState` option, which saves progress, and `SpiderService.resume`, which continues it. Both fail with `ConfigError` when it is `false`. See [resumability](./resumability.md). |

### Worker health

| Option | Type | Default | Contract |
| --- | --- | --- | --- |
| `staleWorkerThresholdMs` | `number` | `300_000` | A worker with no heartbeat for longer than this is treated as stale. Integer from 1 to 2 147 483 647. |
| `staleWorkerCheckIntervalMs` | `number` | `15_000` | How often the spider scans for stale workers, in milliseconds. Integer from 1 to 2 147 483 647. |
| `workerHeartbeatMode` | `'per-iteration' \| 'per-attempt'` | `'per-iteration'` | `'per-iteration'` refreshes the heartbeat once per worker-loop iteration. `'per-attempt'` also refreshes it each time the fetch retry schedule receives a failure, before the backoff delay. |

The spider writes a debug-level log record with `event: 'worker_heartbeat'` for each
heartbeat. See [worker health](./worker-health.md) and
[how to tune worker health](../how-to/tune-worker-health.md).

```ts
import { makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  maxDepth: 3,
  maxPages: 100,
  maxConcurrentWorkers: 5,
  requestDelayMs: 1000,
  resultChannelCapacity: 50,
  customUrlFilters: [/\/wp-admin\//i, /\/api\//i],
  userAgent: 'MyBot/1.0 (+https://example.com/bot)',
})
```

## FileExtensionFilters

Selects the file-extension categories that `shouldFollowUrl` skips. A `true` field skips its
category. Every field defaults to `true`. A field you omit keeps its default.

```ts
interface FileExtensionFilters {
  readonly filterArchives: boolean
  readonly filterImages: boolean
  readonly filterAudio: boolean
  readonly filterVideo: boolean
  readonly filterOfficeDocuments: boolean
  readonly filterOther: boolean
}
```

| Field | Extensions |
| --- | --- |
| `filterArchives` | `.7z` `.7zip` `.bz2` `.rar` `.tar` `.tar.gz` `.xz` `.zip` |
| `filterImages` | `.mng` `.pct` `.bmp` `.gif` `.jpg` `.jpeg` `.png` `.pst` `.psp` `.tif` `.tiff` `.ai` `.drw` `.dxf` `.eps` `.ps` `.svg` `.cdr` `.ico` `.webp` |
| `filterAudio` | `.mp3` `.wma` `.ogg` `.wav` `.ra` `.aac` `.mid` `.au` `.aiff` |
| `filterVideo` | `.3gp` `.asf` `.asx` `.avi` `.mov` `.mp4` `.mpg` `.qt` `.rm` `.swf` `.wmv` `.m4a` `.m4v` `.flv` `.webm` |
| `filterOfficeDocuments` | `.xls` `.xlsm` `.xlsx` `.xltm` `.xltx` `.potm` `.potx` `.ppt` `.pptm` `.pptx` `.pps` `.doc` `.docb` `.docm` `.docx` `.dotm` `.dotx` `.odt` `.ods` `.odg` `.odp` |
| `filterOther` | `.css` `.pdf` `.exe` `.bin` `.rss` `.dmg` `.iso` `.apk` `.jar` `.sh` `.rb` `.js` `.hta` `.bat` `.cpl` `.msi` `.msp` `.py` |

`.pdf` belongs to `filterOther`, not `filterOfficeDocuments`. The match compares the end of
the lower-cased URL path.

```ts
import { makeSpiderConfig } from '@jambudipa/spider'

// Follow image URLs; keep every other category filtered.
const config = makeSpiderConfig({
  fileExtensionFilters: {
    filterArchives: true,
    filterImages: false,
    filterAudio: true,
    filterVideo: true,
    filterOfficeDocuments: true,
    filterOther: true,
  },
})
```

## TechnicalFilters

Turns the technical URL checks on or off. A field you omit keeps its default.

```ts
interface TechnicalFilters {
  readonly filterUnsupportedSchemes: boolean
  readonly filterLongUrls: boolean
  readonly maxUrlLength: number
  readonly filterMalformedUrls: boolean
}
```

| Field | Default | Contract |
| --- | --- | --- |
| `filterUnsupportedSchemes` | `true` | Refuse a URL whose protocol is not in `allowedProtocols`. |
| `filterLongUrls` | `true` | Refuse a URL longer than `maxUrlLength` characters. |
| `maxUrlLength` | `2083` | Length limit in characters. |
| `filterMalformedUrls` | `true` | Refuse a URL that `new URL()` cannot parse. When `false`, such a URL is followed. |

```ts
import { makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  technicalFilters: {
    filterUnsupportedSchemes: true,
    filterLongUrls: false,
    maxUrlLength: 2083,
    filterMalformedUrls: true,
  },
})
```

## DomainEquivalenceConfig

Controls how a link's hostname is compared with the starting domain. Both hostnames are
lower-cased, lose a trailing dot, and are converted to their punycode form before the
comparison.

```ts
interface DomainEquivalenceConfig {
  readonly wwwHandling: 'ignore' | 'strict'
  readonly protocolHandling: 'permissive' | 'strict'
  readonly subdomainHandling: 'strict' | 'ignore'
}
```

| Field | Value | Contract |
| --- | --- | --- |
| `wwwHandling` | `'ignore'` | Remove every leading `www.` before comparing, so `www.example.com` equals `example.com`. |
| | `'strict'` | Compare hostnames as they are. |
| `protocolHandling` | `'permissive'` | Accept any protocol in `allowedProtocols`. |
| | `'strict'` | Also require the starting URL's protocol. |
| `subdomainHandling` | `'strict'` | `sub.example.com` does not match `example.com`. |
| | `'ignore'` | Any subdomain of the starting domain matches. |

## defaultDomainEquivalence

The value used when `domainEquivalence` is unset.

<!-- snippet-check: context
{
  "before": [
    "import { DomainEquivalenceConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
const defaultDomainEquivalence: DomainEquivalenceConfig = {
  wwwHandling: 'ignore',
  protocolHandling: 'permissive',
  subdomainHandling: 'strict',
}
```

```ts
import { defaultDomainEquivalence, makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  domainEquivalence: { ...defaultDomainEquivalence, subdomainHandling: 'ignore' },
})
```

## FetchRetryConfig

The retry policy for one page fetch. It is the inner retry layer; see
[`DomainRetryConfig`](#domainretryconfig) for the outer one, and
[retry layers](../explanation/retry-layers.md) for how they combine.

<!-- snippet-check: context
{
  "before": [
    "import { RetryableErrorKind } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface FetchRetryConfig {
  readonly maxAttempts: number
  readonly baseBackoffMs: number
  readonly retryOn: ReadonlyArray<RetryableErrorKind>
}
```

| Field | Default | Contract |
| --- | --- | --- |
| `maxAttempts` | `3` | Total attempts, including the first. Integer of at least 1. |
| `baseBackoffMs` | `1000` | First delay of the exponential backoff, in milliseconds. |
| `retryOn` | `['timeout', 'http_5xx', 'http_429']` | Error kinds that cause a retry. Any other kind fails at once. |

The built-in adapter returns 4xx and 5xx responses as successes, so `http_*` kinds trigger a
retry only from an adapter that fails with them. See [HTTP adapter](./http-adapter.md).

```ts
import { makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  fetchRetry: {
    maxAttempts: 4,
    baseBackoffMs: 1000,
    retryOn: ['timeout', 'connection_refused', 'http_429', 'http_5xx'],
  },
})
```

## defaultFetchRetry

The value used when `fetchRetry` is unset.

<!-- snippet-check: context
{
  "before": [
    "import { FetchRetryConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
const defaultFetchRetry: FetchRetryConfig = {
  maxAttempts: 3,
  baseBackoffMs: 1000,
  retryOn: ['timeout', 'http_5xx', 'http_429'],
}
```

```ts
import { defaultFetchRetry, makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  fetchRetry: { ...defaultFetchRetry, maxAttempts: 5 },
})
```

## RetryableErrorKind

An alias of `PageFetchErrorKind`. It names the error kinds that `retryOn` accepts.

```ts
type RetryableErrorKind =
  | 'timeout'
  | 'dns'
  | 'http_4xx'
  | 'http_429'
  | 'http_5xx'
  | 'connection_refused'
  | 'other'
```

See [errors](./errors.md) for the `PageFetchError` that carries a kind.

## buildFetchRetrySchedule

Builds the Effect `Schedule` that the page-fetch pipeline uses for a `FetchRetryConfig`.

<!-- snippet-check: context
{
  "before": [
    "import { FetchRetryConfig } from '@jambudipa/spider'",
    "import { Duration, Effect, Schedule } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const buildFetchRetrySchedule: (
  cfg: FetchRetryConfig,
  onAttempt?: Effect.Effect<unknown>
) => Schedule.Schedule<Duration.Duration>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `cfg` | `FetchRetryConfig` | Yes | — | The policy. |
| `onAttempt` | `Effect.Effect<unknown>` | No | none | Runs each time the schedule receives a failure, before the backoff delay. It cannot fail. |

**Returns:** an exponential schedule that starts at `cfg.baseBackoffMs`, allows at most
`cfg.maxAttempts - 1` retries, and continues only while the failure classifies to a kind in
`cfg.retryOn`. A failure that cannot be classified stops the schedule.

```ts
import { buildFetchRetrySchedule, defaultFetchRetry } from '@jambudipa/spider'
import { Effect } from 'effect'

declare const fetchOnce: Effect.Effect<string, Error>

const withRetry = fetchOnce.pipe(
  Effect.retry(
    buildFetchRetrySchedule(defaultFetchRetry, Effect.logDebug('retrying fetch')),
  ),
)
```

## DomainRetryConfig

The outer retry layer. When `enabled` is `true`, `SpiderService.crawl` runs its start URLs in
passes. After each pass, the domains whose `DomainCompleteEvent` matches `retryOn` run again
after `backoffMs`, up to `maxPasses` passes in total.

<!-- snippet-check: context
{
  "before": [
    "import { DomainRetryPassOverrides, DomainRetryPredicate } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface DomainRetryConfig {
  readonly enabled: boolean
  readonly maxPasses: number
  readonly backoffMs: number
  readonly retryOn: DomainRetryPredicate
  readonly passOverrides?: DomainRetryPassOverrides
}
```

| Field | Default | Contract |
| --- | --- | --- |
| `enabled` | `false` | When `false`, one pass runs and the other fields have no effect. |
| `maxPasses` | `1` | Total passes, including the first. Integer of at least 1, and at least 2 when `enabled` is `true`. |
| `backoffMs` | `60_000` | Sleep between passes, in milliseconds. Finite, at least 0. |
| `retryOn` | `{ reasons: ['all_fetches_failed'], maxPagesAttempted: 1 }` | See [`DomainRetryPredicate`](#domainretrypredicate). |
| `passOverrides` | unset | See [`DomainRetryPassOverrides`](#domainretrypassoverrides). |

**Pass behaviour:**

- Each pass emits its own `DomainCompleteEvent`. Its `cycle` field is `0` for the first pass
  and increases by one for each retry pass.
- A `DomainRetryScheduledEvent` is emitted for each domain that will retry, before the
  `backoffMs` sleep. See [events](./events.md).
- Each pass uses a new URL deduplicator, so a retry pass fetches the start URL again and gets
  the full `maxPages` budget.
- All passes share the connection pool, the robots cache, the result channel, and the event
  sink.
- `SpiderCompleteEvent` counts each start URL once in `totalDomains` and sums the pages of all
  passes in `totalPages`.

```ts
import { makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  domainRetry: {
    enabled: true,
    maxPasses: 2,
    backoffMs: 60_000,
    retryOn: { reasons: ['all_fetches_failed'], maxPagesAttempted: 1 },
    passOverrides: {
      concurrency: 1,
      fetchRetry: {
        maxAttempts: 5,
        baseBackoffMs: 5000,
        retryOn: ['timeout', 'connection_refused', 'http_429', 'http_5xx'],
      },
    },
  },
})
```

See [how to retry failed domains](../how-to/retry-failed-domains.md).

## DomainRetryPredicate

Selects the domains that a retry pass repeats. Both conditions must hold.

<!-- snippet-check: context
{
  "before": [
    "import { DomainCompleteReason } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface DomainRetryPredicate {
  readonly reasons: ReadonlyArray<DomainCompleteReason>
  readonly maxPagesAttempted: number
}
```

| Field | Contract |
| --- | --- |
| `reasons` | The `DomainCompleteEvent.reason` values that qualify. Non-empty. |
| `maxPagesAttempted` | The pass's `pagesAttempted` must be at most this value. A domain that attempted more pages is not retried. `Infinity` removes the limit. |

## DomainRetryPassOverrides

Settings that replace the base options on retry passes (cycle 1 and later). An omitted field
keeps the base value.

<!-- snippet-check: context
{
  "before": [
    "import { FetchRetryConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface DomainRetryPassOverrides {
  readonly concurrency?: number | 'unbounded' | 'inherit'
  readonly fetchRetry?: FetchRetryConfig
}
```

| Field | Contract |
| --- | --- |
| `concurrency` | Replaces `concurrency` for retry passes. |
| `fetchRetry` | Replaces `fetchRetry` for retry passes. It is a whole replacement, not a merge. |

## DomainCompleteReason

Why a domain finished a pass. It has the same members as `DomainCompleteEvent.reason`.

```ts
type DomainCompleteReason =
  | 'queue_empty'
  | 'max_pages'
  | 'error'
  | 'robots_blocked'
  | 'all_fetches_failed'
  | 'interrupted'
  | 'interrupt_grace_exceeded'
```

See [events](./events.md#domaincompleteevent) for the meaning of each value.

## defaultDomainRetry

The value used when `domainRetry` is unset. It is disabled.

<!-- snippet-check: context
{
  "before": [
    "import { DomainRetryConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
const defaultDomainRetry: DomainRetryConfig = {
  enabled: false,
  maxPasses: 1,
  backoffMs: 60_000,
  retryOn: { reasons: ['all_fetches_failed'], maxPagesAttempted: 1 },
}
```

```ts
import { defaultDomainRetry, makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  domainRetry: { ...defaultDomainRetry, enabled: true, maxPasses: 2 },
})
```

## CrossDomainRedirectConfig

Controls a start URL whose response comes from a different hostname, such as `example.org`
redirecting to `example.org.au`.

```ts
interface CrossDomainRedirectConfig {
  readonly enabled: boolean
  readonly maxHops: number
}
```

| Field | Default | Contract |
| --- | --- | --- |
| `enabled` | `false` | When `true`, a depth-0 fetch whose final URL has another hostname moves the domain restriction to that hostname, and the spider emits `StartUrlRedirectedEvent`. When `false`, links on the final host are off-domain, and the crawl finds no further pages. |
| `maxHops` | `3` | Informational. The fetch layer follows redirects itself and does not expose the hops, so the spider does not enforce this limit. |

## defaultCrossDomainRedirects

The value used when `crossDomainRedirects` is unset.

<!-- snippet-check: context
{
  "before": [
    "import { CrossDomainRedirectConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
const defaultCrossDomainRedirects: CrossDomainRedirectConfig = {
  enabled: false,
  maxHops: 3,
}
```

```ts
import { defaultCrossDomainRedirects, makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  crossDomainRedirects: { ...defaultCrossDomainRedirects, enabled: true },
})
```

## UserAgentStrategy

Selects the user agent. When `userAgentStrategy` is set, it replaces `userAgent`. The spider
resolves the user agent once for each domain, when the domain's crawl starts, and uses it for
every request to that domain.

```ts
type UserAgentStrategy =
  | { readonly kind: 'static'; readonly userAgent: string }
  | {
      readonly kind: 'rotating'
      readonly pool: ReadonlyArray<string>
      readonly perDomain: boolean
    }
  | { readonly kind: 'custom'; readonly resolver: (url: string) => string }
```

| `kind` | Contract |
| --- | --- |
| `static` | Always `userAgent`. |
| `rotating` | A random entry of `pool`. With `perDomain: true`, the first pick for a domain is reused for that domain for the rest of the `crawl()` call, including retry passes. With `perDomain: false`, each domain start picks again. An empty `pool` gives `''`. |
| `custom` | The result of `resolver`. The spider passes the domain hostname, not the page URL, despite the parameter name. |

Headers other than `User-Agent`, TLS fingerprints, and script execution are outside this
option. For those, see [HTTP adapter](./http-adapter.md).

```ts
import { makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  userAgentStrategy: {
    kind: 'rotating',
    pool: ['BotA/1.0', 'BotB/1.0', 'BotC/1.0'],
    perDomain: true,
  },
})
```

## resolveUserAgent

Returns the user agent that a strategy gives for one domain. It is synchronous.

<!-- snippet-check: context
{
  "before": [
    "import { UserAgentStrategy } from '@jambudipa/spider'",
    "import { HashMap, MutableRef } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const resolveUserAgent: (
  strategy: UserAgentStrategy,
  domain: string,
  cache: MutableRef.MutableRef<HashMap.HashMap<string, string>>
) => string
```

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `strategy` | `UserAgentStrategy` | Yes | The strategy. |
| `domain` | `string` | Yes | The key for `perDomain` stickiness, and the argument to a `custom` resolver. |
| `cache` | `MutableRef<HashMap<string, string>>` | Yes | Owned by the caller. Only `rotating` with `perDomain: true` reads it and writes the first pick for each domain into it. |

**Returns:** the user-agent string.

**Failures:** a `custom` resolver that throws makes this function throw.

```ts
import { resolveUserAgent } from '@jambudipa/spider'
import { HashMap, MutableRef } from 'effect'

const cache = MutableRef.make(HashMap.empty<string, string>())
const strategy = { kind: 'rotating', pool: ['BotA/1.0', 'BotB/1.0'], perDomain: true } as const

const first = resolveUserAgent(strategy, 'example.com', cache)
const again = resolveUserAgent(strategy, 'example.com', cache) // same as `first`
```

## StopMode

What the spider does with in-flight work when a stop condition fires, such as `maxPages` or
an external stop signal.

```ts
type StopMode =
  | 'drain'
  | 'interrupt'
  | { readonly kind: 'interrupt'; readonly gracePeriodMs?: number }
```

| Value | Contract |
| --- | --- |
| `'drain'` (default) | In-flight tasks finish, including their retries. |
| `'interrupt'` | In-flight fetches are cancelled. Workers exit within a grace period of 5000 ms. |
| `{ kind: 'interrupt', gracePeriodMs }` | As `'interrupt'`, with your grace period in milliseconds. An omitted `gracePeriodMs` is 5000. |

The `externalStopSignal` option of `SpiderService.crawl` has effect only in interrupt mode.
Interrupt mode emits `WorkerInterruptedEvent`, `DomainStoppedEvent`, and
`SpiderStoppedEvent`, and can complete a domain with the reasons `'interrupted'` or
`'interrupt_grace_exceeded'`. See [events](./events.md) and
[how to stop a crawl early](../how-to/stop-a-crawl-early.md).

```ts
import { makeSpiderConfig } from '@jambudipa/spider'

const config = makeSpiderConfig({
  maxPages: 50,
  stopMode: { kind: 'interrupt', gracePeriodMs: 3000 },
})
```

## ResolvedStopMode

The normalised form that `getStopMode()` returns.

```ts
interface ResolvedStopMode {
  readonly kind: 'drain' | 'interrupt'
  readonly gracePeriodMs: number
}
```

| `stopMode` option | Resolved value |
| --- | --- |
| unset or `'drain'` | `{ kind: 'drain', gracePeriodMs: 5000 }` |
| `'interrupt'` | `{ kind: 'interrupt', gracePeriodMs: 5000 }` |
| `{ kind: 'interrupt' }` | `{ kind: 'interrupt', gracePeriodMs: 5000 }` |
| `{ kind: 'interrupt', gracePeriodMs: n }` | `{ kind: 'interrupt', gracePeriodMs: n }` |

```ts
import { makeSpiderConfig } from '@jambudipa/spider'
import { Effect } from 'effect'

const mode = Effect.runSync(makeSpiderConfig({ stopMode: 'interrupt' }).getStopMode())
// { kind: 'interrupt', gracePeriodMs: 5000 }
```

## Related pages

- [Spider](./spider.md) — `SpiderService`, which reads this configuration.
- [HTTP adapter](./http-adapter.md) — the `HttpAdapter` and `HttpAdapterSelector` contract.
- [Resumability](./resumability.md) — storage backends and persistence strategies.
- [Events](./events.md) — the events that several options control.
- [Retry layers](../explanation/retry-layers.md) — how `fetchRetry` and `domainRetry` combine.
