---
title: URL deduplication
doc-type: reference
sources: [src/lib/UrlDeduplicator/UrlDeduplicator.service.ts, src/lib/utils/url-deduplication.ts]
---

# URL deduplication

> **TL;DR:** Two separate tools decide whether URLs are the same. `UrlDeduplicatorService`
> is the concurrency-safe set that the spider uses to avoid fetching a page twice; it
> normalises URLs when `normalizeUrlsForDeduplication` is on. The functions
> `parseUrl`, `normalizeUrl`, `deduplicateUrls` and `createUrlDeduplicator` apply a
> configurable `DeduplicationStrategy`; the spider uses `deduplicateUrls` on its start
> URLs, which keeps one URL for each domain.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `UrlDeduplicatorService`, `DEFAULT_DEDUPLICATION_STRATEGY`, `parseUrl`, `normalizeUrl`, `deduplicateUrls`, `createUrlDeduplicator` (values); `IUrlDeduplicator`, `DeduplicationStrategy`, `UrlWithMetadata`, `NormalizedUrl` (types) |

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`IUrlDeduplicator`](#iurldeduplicator) | Type | The interface of a seen-URL set |
| [`UrlDeduplicatorService`](#urldeduplicatorservice) | Service | The spider's seen-URL set |
| [`DeduplicationStrategy`](#deduplicationstrategy) | Type | Rules for `normalizeUrl` and its callers |
| [`DEFAULT_DEDUPLICATION_STRATEGY`](#default_deduplication_strategy) | Constant | The default rules |
| [`UrlWithMetadata`](#urlwithmetadata) | Type | Input item for `deduplicateUrls` |
| [`NormalizedUrl`](#normalizedurl) | Type | Output of `normalizeUrl` |
| [`parseUrl`](#parseurl) | Function | Parses a URL, failing with `ValidationError` |
| [`normalizeUrl`](#normalizeurl) | Function | Applies a strategy to one URL |
| [`deduplicateUrls`](#deduplicateurls) | Function | Keeps one URL for each domain key |
| [`createUrlDeduplicator`](#createurldeduplicator) | Function | Builds a stateful set that uses a strategy |

## IUrlDeduplicator

The interface of a concurrency-safe set of seen URLs.

<!-- snippet-check: context
{
  "before": [
    "import { Effect } from 'effect'"
  ]
}
-->
```ts
interface IUrlDeduplicator {
  tryAdd(_url: string): Effect.Effect<boolean>
  contains(_url: string): Effect.Effect<boolean>
  size(): Effect.Effect<number>
  clear(): Effect.Effect<void>
}
```

| Method | Returns | Contract |
| --- | --- | --- |
| `tryAdd(url)` | `boolean` | `true` when the URL was new and is now in the set; `false` when it was already there. The check and the add are one atomic step. |
| `contains(url)` | `boolean` | `true` when the URL is in the set. |
| `size()` | `number` | The number of unique URLs in the set. |
| `clear()` | `void` | Removes every URL. |

Use `tryAdd` instead of `contains` followed by an add when several fibers share the set.

```ts
import type { IUrlDeduplicator } from '@jambudipa/spider'
import { Effect } from 'effect'

const markOnce = (dedup: IUrlDeduplicator, url: string) =>
  Effect.gen(function* () {
    const added = yield* dedup.tryAdd(url)
    if (!added) yield* Effect.logDebug(`already seen: ${url}`)
    return added
  })
```

## UrlDeduplicatorService

The seen-URL set that the spider uses inside each domain crawl. Its tag key is
`'@jambudipa.io/UrlDeduplicatorService'`. A semaphore with one permit serialises every
method.

<!-- snippet-check: skip signature shorthand: the { make } field names an internal value -->
```ts
class UrlDeduplicatorService extends Context.Service<UrlDeduplicatorService>()(
  '@jambudipa.io/UrlDeduplicatorService',
  { make }
) {
  static readonly layer: Layer.Layer<UrlDeduplicatorService, never, never>
}
```

| Member | Type | Contract |
| --- | --- | --- |
| `tryAdd` | `(url: string) => Effect.Effect<boolean>` | As in `IUrlDeduplicator`. |
| `contains` | `(url: string) => Effect.Effect<boolean>` | As in `IUrlDeduplicator`. |
| `size` | `() => Effect.Effect<number>` | As in `IUrlDeduplicator`. |
| `clear` | `() => Effect.Effect<MutableHashSet.MutableHashSet<string>>` | Removes every URL. The success value is the emptied internal set. |
| `UrlDeduplicatorService.make` | `Effect.Effect<…, never, SpiderConfig>` | Builds a new, empty set from the `SpiderConfig` in context. |
| `UrlDeduplicatorService.layer` | `Layer.Layer<UrlDeduplicatorService, never, never>` | `make` with the default `SpiderConfig.layer` already provided. |

When `normalizeUrlsForDeduplication` is `true` (the default), each URL is normalised
before it is stored or looked up:

| Rule | Effect |
| --- | --- |
| Path | Runs of `/` become one `/`; one trailing `/` is removed; an empty path becomes `/`. |
| Fragment | Removed. |
| Port | `:80` on `http:` and `:443` on `https:` are removed. |
| Query | Parameters are sorted by name. Values of a repeated name keep their order. |
| User information | Kept. |
| Host and protocol | Kept as the `URL` parser returns them. |

A URL that does not parse is stored as given. When `normalizeUrlsForDeduplication` is
`false`, every URL is stored as given.

The spider builds a fresh set for each domain and each retry pass, from its own
configuration. It does not use the instance in your context.

**Requirements:** none for `layer`; `SpiderConfig` for `make`.

```ts
import { UrlDeduplicatorService } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const seen = yield* UrlDeduplicatorService
  const first = yield* seen.tryAdd('https://example.com/a/?b=2&a=1#top')
  const second = yield* seen.tryAdd('https://example.com/a?a=1&b=2')
  const count = yield* seen.size()
  console.log(first, second, count) // true false 1
}).pipe(Effect.provide(UrlDeduplicatorService.layer))
```

To store URLs without normalisation, build the layer from your own configuration:

```ts
import { makeSpiderConfig, SpiderConfig, UrlDeduplicatorService } from '@jambudipa/spider'
import { Layer } from 'effect'

const RawUrlSet = Layer.effect(UrlDeduplicatorService, UrlDeduplicatorService.make).pipe(
  Layer.provide(
    SpiderConfig.layerWith(makeSpiderConfig({ normalizeUrlsForDeduplication: false }))
  )
)
```

## DeduplicationStrategy

The rules that `normalizeUrl`, `deduplicateUrls` and `createUrlDeduplicator` apply.

```ts
interface DeduplicationStrategy {
  wwwHandling: 'ignore' | 'preserve' | 'prefer-www' | 'prefer-non-www'
  protocolHandling: 'ignore' | 'preserve' | 'prefer-https'
  trailingSlashHandling: 'ignore' | 'preserve'
  queryParamHandling: 'ignore' | 'preserve' | 'sort'
  fragmentHandling: 'ignore' | 'preserve'
}
```

| Field | Value | Effect in `normalizeUrl` |
| --- | --- | --- |
| `wwwHandling` | `'ignore'` | Removes a leading `www.` from the host. |
| | `'prefer-non-www'` | Removes a leading `www.` from the host. In `deduplicateUrls`, a non-`www` URL replaces a `www` URL with the same key. |
| | `'prefer-www'` | Adds `www.` when the host does not start with it. In `deduplicateUrls`, a `www` URL replaces a non-`www` URL with the same key. |
| | `'preserve'` | Keeps the host. In `deduplicateUrls`, the key becomes the whole normalised URL. |
| `protocolHandling` | `'prefer-https'` | Sets the protocol to `https:`. |
| | `'ignore'`, `'preserve'` | Keep the protocol. |
| `trailingSlashHandling` | `'ignore'` | Removes one trailing `/`; an empty path becomes `/`. |
| | `'preserve'` | Keeps the path. |
| `queryParamHandling` | `'ignore'` | Removes the query string. |
| | `'sort'` | Sorts parameters by name. |
| | `'preserve'` | Keeps the query string. |
| `fragmentHandling` | `'ignore'` | Removes the fragment. |
| | `'preserve'` | Keeps the fragment. |

In every case the host is lower-cased and the port and user information are kept.

```ts
import { DEFAULT_DEDUPLICATION_STRATEGY, type DeduplicationStrategy } from '@jambudipa/spider'

const strict: DeduplicationStrategy = {
  ...DEFAULT_DEDUPLICATION_STRATEGY,
  wwwHandling: 'preserve',
  protocolHandling: 'preserve',
  queryParamHandling: 'sort',
}
```

## DEFAULT_DEDUPLICATION_STRATEGY

The strategy that the functions use when you pass none.

<!-- snippet-check: context
{
  "before": [
    "import { DeduplicationStrategy } from '@jambudipa/spider'"
  ]
}
-->
```ts
const DEFAULT_DEDUPLICATION_STRATEGY: DeduplicationStrategy = {
  wwwHandling: 'ignore',
  protocolHandling: 'prefer-https',
  trailingSlashHandling: 'ignore',
  queryParamHandling: 'preserve',
  fragmentHandling: 'ignore',
}
```

`crawl` does not use this constant for its start URLs. It always sets `protocolHandling`
to `'preserve'`, and takes `wwwHandling` from `domainEquivalence` (`'ignore'` stays
`'ignore'`; `'strict'` becomes `'preserve'`).

```ts
import { DEFAULT_DEDUPLICATION_STRATEGY, normalizeUrl } from '@jambudipa/spider'

const same = normalizeUrl('http://example.com/', DEFAULT_DEDUPLICATION_STRATEGY)
```

## UrlWithMetadata

An input item for `deduplicateUrls`.

```ts
interface UrlWithMetadata {
  url: string
  metadata?: Record<string, unknown>
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `url` | `string` | Yes | The URL before normalisation. |
| `metadata` | `Record<string, unknown>` | No | Caller data. It does not affect deduplication and stays on the item that is kept. |

```ts
import type { UrlWithMetadata } from '@jambudipa/spider'

const starts: UrlWithMetadata[] = [
  { url: 'https://example.com/', metadata: { source: 'seed-list' } },
  { url: 'https://www.example.com/blog' },
]
```

## NormalizedUrl

The output of `normalizeUrl`.

```ts
interface NormalizedUrl {
  original: string
  normalized: string
  domain: string
  metadata?: Record<string, unknown>
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `original` | `string` | The input URL. |
| `normalized` | `string` | The URL after the strategy's rules. |
| `domain` | `string` | The lower-cased host without a leading `www.`, whatever `wwwHandling` is. |
| `metadata` | `Record<string, unknown>` (optional) | Declared on the type. `normalizeUrl` does not set it. |

```ts
import { normalizeUrl, type NormalizedUrl } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const n: NormalizedUrl = yield* normalizeUrl('http://www.Example.com/docs/#intro')
  console.log(n.normalized, n.domain) // https://example.com/docs example.com
})
```

## parseUrl

Parses a string with the `URL` constructor.

<!-- snippet-check: context
{
  "before": [
    "import { ValidationError } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const parseUrl: (url: string) => Effect.Effect<URL, ValidationError>
```

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `url` | `string` | Yes | An absolute URL. |

**Returns:** the parsed `URL`.

**Failures:** `ValidationError` with `field: 'url'`, `value: url` and
`constraint: 'Invalid URL format'` when the string does not parse.

```ts
import { parseUrl } from '@jambudipa/spider'
import { Effect } from 'effect'

const host = parseUrl('https://example.com/path').pipe(Effect.map((u) => u.hostname))
```

## normalizeUrl

Applies a strategy to one URL.

<!-- snippet-check: context
{
  "before": [
    "import { DeduplicationStrategy, NormalizedUrl, ValidationError } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const normalizeUrl: (
  url: string,
  strategy?: DeduplicationStrategy
) => Effect.Effect<NormalizedUrl, ValidationError>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `url` | `string` | Yes | — | An absolute URL. |
| `strategy` | `DeduplicationStrategy` | No | `DEFAULT_DEDUPLICATION_STRATEGY` | The rules to apply. |

**Returns:** a [`NormalizedUrl`](#normalizedurl).

**Failures:** `ValidationError` from [`parseUrl`](#parseurl).

With the default strategy, `'http://www.Example.com/docs/#intro'` becomes
`'https://example.com/docs'` with `domain` `'example.com'`.

## deduplicateUrls

Reduces a list of URLs to one item for each key.

<!-- snippet-check: context
{
  "before": [
    "import { DeduplicationStrategy, UrlWithMetadata } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const deduplicateUrls: (
  urls: UrlWithMetadata[],
  strategy?: DeduplicationStrategy
) => Effect.Effect<{
  deduplicated: UrlWithMetadata[]
  skipped: Array<{ url: string; reason: string }>
  stats: { total: number; unique: number; duplicates: number; invalid: number }
}>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `urls` | `UrlWithMetadata[]` | Yes | — | The candidates, in priority order. |
| `strategy` | `DeduplicationStrategy` | No | `DEFAULT_DEDUPLICATION_STRATEGY` | The rules to apply. |

The key of each URL is its `NormalizedUrl.domain`, so the result holds at most one URL
for each domain. When `wwwHandling` is `'preserve'`, the key is the normalised URL
instead. The first URL with a key is kept, except that `'prefer-www'` and
`'prefer-non-www'` replace it with a later preferred variant. The kept items are the
original input objects, not normalised copies.

**Returns:**

| Field | Contract |
| --- | --- |
| `deduplicated` | The kept items, in the order their keys first appear in `urls`. A replacing variant takes the slot of the URL it replaces. |
| `skipped` | Each dropped URL with a reason: `'Duplicate of: <kept url>'`, `'Replaced by preferred variant: <url>'`, or `'Invalid URL: <message>'`. |
| `stats.total` | The number of input items. |
| `stats.unique` | The number of kept items. |
| `stats.duplicates` | The number of `'Duplicate of'` entries. Replacements are not counted. |
| `stats.invalid` | The number of URLs that did not parse. |

**Failures:** none. An invalid URL goes into `skipped` and the function logs a warning.

```ts
import { deduplicateUrls, type UrlWithMetadata } from '@jambudipa/spider'
import { Effect } from 'effect'

const starts: UrlWithMetadata[] = [
  { url: 'https://example.com/', metadata: { source: 'seed-list' } },
  { url: 'https://www.example.com/blog' },
  { url: 'not a url' },
]

const program = Effect.gen(function* () {
  const { deduplicated, skipped, stats } = yield* deduplicateUrls(starts)
  // deduplicated: [{ url: 'https://example.com/', metadata: { source: 'seed-list' } }]
  // skipped: 'https://www.example.com/blog' (Duplicate of: https://example.com/)
  //          'not a url' (Invalid URL: …)
  // stats: { total: 3, unique: 1, duplicates: 1, invalid: 1 }
})
```

## createUrlDeduplicator

Builds a stateful seen-URL set that compares URLs by `normalizeUrl(url, strategy).normalized`.

<!-- snippet-check: context
{
  "before": [
    "import { DeduplicationStrategy, ValidationError } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const createUrlDeduplicator: (strategy?: DeduplicationStrategy) => Effect.Effect<{
  hasSeenUrl: (url: string) => Effect.Effect<boolean, ValidationError>
  markUrlSeen: (url: string) => Effect.Effect<boolean, ValidationError>
  getStats: () => Effect.Effect<{ processed: number; unique: number; duplicates: number }>
  reset: () => Effect.Effect<void>
}>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `strategy` | `DeduplicationStrategy` | No | `DEFAULT_DEDUPLICATION_STRATEGY` | The rules to apply. |

| Method | Contract |
| --- | --- |
| `hasSeenUrl(url)` | `true` when the normalised URL is in the set. Does not change the set or the counters. |
| `markUrlSeen(url)` | Adds the normalised URL. Returns `true` when it was new and `false` when it was a duplicate. Increments `processed`, and `unique` or `duplicates`. |
| `getStats()` | The current counters. |
| `reset()` | Empties the set and sets every counter to `0`. |

**Failures:** `hasSeenUrl` and `markUrlSeen` fail with `ValidationError` when the URL
does not parse.

Unlike `UrlDeduplicatorService`, the read and the write in `markUrlSeen` are separate
steps, not one atomic step.

```ts
import { createUrlDeduplicator, DEFAULT_DEDUPLICATION_STRATEGY } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const dedup = yield* createUrlDeduplicator({
    ...DEFAULT_DEDUPLICATION_STRATEGY,
    queryParamHandling: 'sort',
  })
  yield* dedup.markUrlSeen('https://example.com/a?b=2&a=1')
  const seen = yield* dedup.hasSeenUrl('https://example.com/a?a=1&b=2') // true
  const stats = yield* dedup.getStats() // { processed: 1, unique: 1, duplicates: 0 }
  yield* dedup.reset()
})
```

## Related

- [Spider service and crawl results](./spider.md)
- [Configuration reference](./configuration.md)
- [Errors reference](./errors.md)
- [Web scraping concepts](../explanation/web-scraping-concepts.md)
