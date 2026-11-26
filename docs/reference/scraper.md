---
title: Scraper service
doc-type: reference
sources: [src/lib/Scraper/Scraper.service.ts]
---

# Scraper service

> **TL;DR:** `ScraperService.fetchAndParse` fetches one URL through an HTTP adapter,
> rejects content that is not text, parses the HTML, and returns validated `PageData`
> with the post-redirect URL. The spider uses it for every page; you can also call it
> directly for a single fetch. The two sentinel strings mark DNS and connection-refused
> failures from custom adapters.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `ScraperService`, `ADAPTER_DNS_SENTINEL`, `ADAPTER_CONN_REFUSED_SENTINEL` |

## ScraperService

Fetches and parses a single page. Its tag key is `'@jambudipa.io/ScraperService'`. It
does not extract links; that is the job of the [link extractor](./link-extractor.md).

<!-- snippet-check: skip signature shorthand: the { make } field names an internal value -->
```ts
class ScraperService extends Context.Service<ScraperService>()(
  '@jambudipa.io/ScraperService',
  { make }
) {
  static readonly layer: Layer.Layer<ScraperService, never, never>
}
```

| Static member | Type | Contract |
| --- | --- | --- |
| `ScraperService.layer` | `Layer.Layer<ScraperService, never, never>` | The default service. It has no dependencies. |
| `ScraperService.make` | `Effect.Effect<{ fetchAndParse }, never, never>` | Builds the service value. |

**Requirements:** none. `SpiderService.layer` already provides this layer.

### fetchAndParse

<!-- snippet-check: context
{
  "before": [
    "import { ContentTypeError, HttpAdapter, HttpAdapterSelector, NetworkError, PageData, RequestAbortError, ResponseError } from '@jambudipa/spider'",
    "import { Effect, Schema } from 'effect'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
fetchAndParse: (
  url: string,
  depth?: number,
  userAgent?: string,
  httpAdapter?: HttpAdapter | HttpAdapterSelector,
  followRedirects?: boolean,
  requestHeaders?: Readonly<Record<string, string>>
) => Effect.Effect<
  { pageData: PageData; finalUrl: string },
  NetworkError | ResponseError | ContentTypeError | RequestAbortError | Schema.SchemaError,
  never
>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `url` | `string` | Yes | — | The URL to fetch. |
| `depth` | `number` | No | `0` | Copied to `pageData.depth`. |
| `userAgent` | `string` | No | `'JambudipaSpider/1.0'` | Sent as the request's user agent. |
| `httpAdapter` | `HttpAdapter \| HttpAdapterSelector` | No | `defaultUndiciAdapter` | The fetcher, or a function that picks one for each request. See the [HTTP adapter reference](./http-adapter.md). |
| `followRedirects` | `boolean` | No | `true` | Sent as `request.followRedirects`. When `false`, the default adapter returns a 3xx response as the page. |
| `requestHeaders` | `Readonly<Record<string, string>>` | No | — | Extra request headers, such as the headers that middleware sets. The `userAgent` value still wins. |

The method sends the adapter a request with `timeoutMs: 30000` and a random
`requestId`. The adapter owns the timeout. After the response arrives, the method:

1. Rejects the response when its `content-type` header is present and contains none of
   `text/html`, `application/xhtml` or `text/`. An empty or missing header passes.
2. Rejects the response when `body` is not a string.
3. Parses the HTML and fills `title`, `metadata` and `commonMetadata`.
4. Decodes the result with [`PageDataSchema`](./page-data.md#pagedataschema).

**Returns:** `pageData`, the validated page, and `finalUrl`, the adapter's `url` after
redirects. `pageData.url` is the requested `url`.

**Failures:**

| Error | Condition |
| --- | --- |
| `RequestAbortError` | The adapter failed with kind `timeout`. |
| `NetworkError` | The adapter failed with kind `http_4xx`, `http_429`, `http_5xx`, `dns`, `connection_refused` or `other`. For the HTTP kinds, a missing `statusCode` becomes `400`, `429` or `500` to match the kind. |
| `ContentTypeError` | The content type is not text, as in step 1. |
| `ResponseError` | The adapter returned a `body` that is not a string. |
| `Schema.SchemaError` | The parsed page broke `PageDataSchema`, for example a status outside 100 to 599. |

The spider maps these errors to a [`PageFetchErrorKind`](./spider.md#pagefetcherrorkind)
on `CrawlResultError`. See the [errors reference](./errors.md) for the error classes.

```ts
import { ScraperService, defaultUndiciAdapter } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const scraper = yield* ScraperService
  const { pageData, finalUrl } = yield* scraper.fetchAndParse(
    'https://example.com',
    0,
    'MyBot/1.0 (+https://example.com/bot)',
    defaultUndiciAdapter
  )
  console.log(pageData.title, pageData.statusCode, finalUrl)
}).pipe(
  Effect.catchTag('ContentTypeError', (e) => Effect.logWarning(`skipped: ${e.message}`)),
  Effect.provide(ScraperService.layer)
)

Effect.runPromise(program)
```

## ADAPTER_DNS_SENTINEL

```ts
const ADAPTER_DNS_SENTINEL = '[adapter-kind:dns:ENOTFOUND]'
```

When an adapter fails with kind `dns`, `fetchAndParse` sets the `NetworkError` cause to
this string, a space, and the adapter's message. The spider recognises the prefix and
reports the kind `'dns'`. The sentinel is checked before raw error codes, so an adapter
message that happens to contain `ECONNREFUSED` cannot change the kind. The source marks
the constant as internal.

```ts
import { ADAPTER_DNS_SENTINEL } from '@jambudipa/spider'

const isAdapterDnsFailure = (cause: unknown): boolean =>
  String(cause).startsWith(ADAPTER_DNS_SENTINEL)
```

## ADAPTER_CONN_REFUSED_SENTINEL

```ts
const ADAPTER_CONN_REFUSED_SENTINEL = '[adapter-kind:connection_refused:ECONNREFUSED]'
```

The same mechanism for an adapter failure of kind `connection_refused`. The spider
reports the kind `'connection_refused'`. The source marks the constant as internal.

```ts
import { ADAPTER_CONN_REFUSED_SENTINEL } from '@jambudipa/spider'

const isAdapterRefusal = (cause: unknown): boolean =>
  String(cause).startsWith(ADAPTER_CONN_REFUSED_SENTINEL)
```

## Related

- [How to use a custom HTTP adapter](../how-to/use-a-custom-http-adapter.md)
- [HTTP adapter reference](./http-adapter.md)
- [Page data reference](./page-data.md)
- [Spider service and crawl results](./spider.md)
