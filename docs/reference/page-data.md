---
title: Page data
doc-type: reference
sources: [src/lib/PageData/PageData.ts]
---

# Page data

> **TL;DR:** `PageData` is the validated record of one fetched page: its URL, HTML,
> title, meta tags, status, headers, timing, crawl depth and optional extracted data.
> `PageDataSchema` is the Effect schema that defines and validates it. A successful
> `CrawlResult` carries a `PageData` in `pageData`.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `PageDataSchema` (value), `PageData` (type) |

## PageDataSchema

The runtime schema for a fetched page. `ScraperService.fetchAndParse` decodes every page
with it, so a malformed page fails before it reaches a sink.

<!-- snippet-check: skip signature shorthand: schema fields listed without separators -->
```ts
const PageDataSchema: Schema.Struct<{
  url: Schema.String              // must satisfy URL.canParse
  html: Schema.String
  title: Schema.optional(Schema.String)
  metadata: Schema.Record(Schema.String, Schema.String)
  commonMetadata: Schema.optional(Schema.Struct({
    description: Schema.optional(Schema.String)
    keywords: Schema.optional(Schema.String)
    author: Schema.optional(Schema.String)
    robots: Schema.optional(Schema.String)
  }))
  statusCode: Schema.Number       // integer, 100 to 599
  headers: Schema.Record(Schema.String, Schema.String)
  fetchedAt: Schema.Date
  scrapeDurationMs: Schema.Number
  depth: Schema.Number            // integer, 0 or more
  extractedData: Schema.optional(Schema.Record(Schema.String, Schema.Unknown))
}>
```

The block above summarises the schema definition; it is not literal TypeScript.

| Field | Type | Required | Constraint | Contract |
| --- | --- | --- | --- | --- |
| `url` | `string` | Yes | `URL.canParse(url)` must be true. Failure message: `'Invalid URL format'`. | The URL that was requested. The post-redirect URL is not stored here; `fetchAndParse` returns it as `finalUrl`. |
| `html` | `string` | Yes | — | The response body. |
| `title` | `string` | No | — | The text of `<title>`. Absent when the title is empty. |
| `metadata` | `Record<string, string>` | Yes | — | Every `<meta>` tag that has `content`, keyed by `name`, else `property`, else `http-equiv`. |
| `commonMetadata` | object | No | — | `description`, `keywords`, `author` and `robots` copied from `metadata`. Absent when none of the four is present. |
| `statusCode` | `number` | Yes | Integer from 100 to 599. | The response status. |
| `headers` | `Record<string, string>` | Yes | — | All response headers, as the HTTP adapter returned them. |
| `fetchedAt` | `Date` | Yes | — | When the fetch started. |
| `scrapeDurationMs` | `number` | Yes | — | Milliseconds for the whole fetch and parse. |
| `depth` | `number` | Yes | Integer, 0 or more. | Hops from the start URL. |
| `extractedData` | `Record<string, unknown>` | No | — | The output of a `DataExtractionConfig`. Present only when the crawl task had one. See [`DataExtractionConfig`](./spider.md#dataextractionconfig). |

**Failures:** decoding fails with `Schema.SchemaError` when a field is missing, has the
wrong type, or breaks a constraint.

```ts
import { PageDataSchema } from '@jambudipa/spider'
import { Schema } from 'effect'

const decodePage = Schema.decodeUnknownEffect(PageDataSchema)

const restored = decodePage({
  url: 'https://example.com/',
  html: '<html><title>Example</title></html>',
  title: 'Example',
  metadata: {},
  statusCode: 200,
  headers: { 'content-type': 'text/html' },
  fetchedAt: new Date('2026-01-01T00:00:00Z'),
  scrapeDurationMs: 120,
  depth: 0,
})
```

## PageData

The TypeScript type of a decoded page. It is derived from `PageDataSchema`, so every
field is `readonly`.

<!-- snippet-check: context
{
  "before": [
    "import { PageDataSchema } from '@jambudipa/spider'",
    "import { Schema } from 'effect'"
  ]
}
-->
```ts
type PageData = Schema.Schema.Type<typeof PageDataSchema>
```

```ts
type PageData = {
  readonly url: string
  readonly html: string
  readonly title?: string | undefined
  readonly metadata: { readonly [x: string]: string }
  readonly commonMetadata?: {
    readonly description?: string | undefined
    readonly keywords?: string | undefined
    readonly author?: string | undefined
    readonly robots?: string | undefined
  } | undefined
  readonly statusCode: number
  readonly headers: { readonly [x: string]: string }
  readonly fetchedAt: Date
  readonly scrapeDurationMs: number
  readonly depth: number
  readonly extractedData?: { readonly [x: string]: unknown } | undefined
}
```

The fields and their contracts are those of [`PageDataSchema`](#pagedataschema).
`PageData` has no `links` field. Link discovery is the job of the
[link extractor](./link-extractor.md).

```ts
import { CrawlResult, type PageData } from '@jambudipa/spider'
import { Effect, Sink } from 'effect'

const summarise = (page: PageData): string =>
  `${page.statusCode} ${page.url} (${page.scrapeDurationMs} ms, depth ${page.depth})`

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) console.log(summarise(result.pageData))
  })
)
```

## Related

- [Spider service and crawl results](./spider.md)
- [Scraper service](./scraper.md)
- [How to extract data](../how-to/data-extraction.md)
