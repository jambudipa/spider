---
title: How to extract structured data from pages
doc-type: how-to
sources:
  - src/lib/Spider/Spider.service.ts
  - src/lib/PageData/PageData.ts
  - src/lib/LinkExtractor/LinkExtractor.service.ts
  - src/lib/Scraper/Scraper.service.ts
---

# How to extract structured data from pages

> **TL;DR:** Pass an `extractData` map of CSS selectors to `spider.crawl`, and read the values
> from `result.pageData.extractedData` in your sink. The spider applies `extractData` only to the
> start-URL pages. For every other page, read `pageData.title` and `pageData.metadata`, or parse
> `pageData.html` in the sink.

## When you need this

Use this guide when you want named values (headings, prices, links, lists of products) from the
pages a crawl fetches, rather than the raw HTML.

## Prerequisites

- A working crawl with `SpiderService`. See the
  [getting-started tutorial](../tutorials/getting-started.md).
- The CSS selectors for the values you want. Inspect the page in a browser to find them.

## Steps

### 1. Declare the fields and crawl

Each key of `extractData` names one field of the result. A value is a CSS selector string or a
field object with `selector` and, optionally, `attribute`, `multiple`, `exists`, or `fields`.

```typescript
import { Effect, Layer, Sink } from 'effect';
import {
  CrawlResult,
  type DataExtractionConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
  makeSpiderConfig,
} from '@jambudipa/spider';

const extractData: DataExtractionConfig = {
  // A string is a CSS selector: the trimmed text of every match, joined.
  heading: 'h1',
  // One attribute of the first match.
  canonical: { selector: 'link[rel="canonical"]', attribute: 'href' },
  // The trimmed text of each match, as an array.
  tags: { selector: '.tag', multiple: true },
  // One attribute of each match, as an array.
  imageUrls: { selector: 'img.product-image', attribute: 'src', multiple: true },
  // A boolean: does any element match?
  hasCookieBanner: { selector: '#cookie-banner', exists: true },
  // One object for each match, with fields read inside that match.
  products: {
    selector: '.product-card',
    multiple: true,
    fields: {
      name: { selector: '.product-title' },
      price: { selector: '.price' },
      link: { selector: 'a', attribute: 'href' },
    },
  },
};

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result) && result.pageData.extractedData) {
      console.log(result.pageData.url, result.pageData.extractedData);
    }
  })
);

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl('https://web-scraping.dev/products', sink, { extractData });
});

const config = makeSpiderConfig({ maxPages: 1, maxDepth: 0 });

Effect.runPromise(
  program.pipe(
    Effect.provide(
      SpiderService.layer.pipe(
        Layer.provide(
          Layer.mergeAll(SpiderConfig.layerWith(config), SpiderEventSinkNoop)
        )
      )
    )
  )
);
```

The field shapes produce these values:

| Field shape | Value in `extractedData` |
| --- | --- |
| `'h1'` (a string) | The trimmed text of all matches, concatenated. |
| `{ selector, attribute }` | The attribute of the first match. |
| `{ selector }` | The trimmed text of all matches, concatenated. |
| `{ selector, multiple: true }` | An array with the trimmed text of each match. |
| `{ selector, attribute, multiple: true }` | An array with the attribute of each match. |
| `{ selector, exists: true }` | `true` when any element matches; otherwise `false`. |
| `{ selector, multiple: true, fields }` | An array with one object for each match. Each nested field reads its own `selector` inside the match: text by default, or its `attribute`. |

A field with no match is `undefined`: empty text and empty arrays are not kept. `fields` takes
effect only with `multiple: true`. The extractor does not transform values; convert them in the
sink.

### 2. Check and convert the values in the sink

`extractedData` has the type `Record<string, unknown>`. Decode a field before you use it. This
example decodes the `products` field and converts each price to a number:

```typescript
import { Effect, Schema } from 'effect';
import type { PageData } from '@jambudipa/spider';

const Product = Schema.Struct({
  name: Schema.String,
  price: Schema.String,
  link: Schema.optional(Schema.String),
});

const readProducts = (pageData: PageData) =>
  Schema.decodeUnknownEffect(Schema.Array(Product))(
    pageData.extractedData?.products ?? []
  ).pipe(
    Effect.map((products) =>
      products.map((p) => ({ ...p, price: Number.parseFloat(p.price.replace(/[^0-9.]/g, '')) }))
    )
  );
```

## Variations

### Read data from every page, not only the start pages

The spider does not pass `extractData` to the pages it discovers through links, so their
`extractedData` is `undefined`. Every `CrawlResultOk` carries the parsed `title`, all `<meta>`
values in `metadata` (keyed by `name`, `property`, or `http-equiv`), and `commonMetadata` with
`description`, `keywords`, `author`, and `robots`:

```typescript
import { Effect, Sink } from 'effect';
import { CrawlResult } from '@jambudipa/spider';

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (!CrawlResult.isOk(result)) return;
    const { url, title, metadata, commonMetadata, depth } = result.pageData;
    console.log({
      url,
      depth,
      title,
      description: commonMetadata?.description,
      ogImage: metadata['og:image'],
    });
  })
);
```

For any other value, parse `pageData.html` yourself. This example uses
[cheerio](https://cheerio.js.org/); install it with `npm install cheerio`:

```typescript
import { Effect, Sink } from 'effect';
import * as cheerio from 'cheerio';
import { CrawlResult } from '@jambudipa/spider';

const sink = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (!CrawlResult.isOk(result)) return;
    const $ = cheerio.load(result.pageData.html);
    const prices = $('.price')
      .map((_, el) => $(el).text().trim())
      .get();
    console.log(result.pageData.url, prices);
  })
);
```

### Control which links the crawl follows

Pass `linkExtractorConfig` to `spider.crawl`. It applies to every page of the crawl. With
`restrictCss`, the spider reads links only from elements that match the selectors:

```typescript
import { Effect, Sink } from 'effect';
import { SpiderService } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl('https://web-scraping.dev/products', Sink.drain, {
    linkExtractorConfig: {
      restrictCss: ['.products a', '.paging a'],
      attrs: ['href'],
    },
  });
});
```

The default is the `a`, `area`, `form`, `frame`, `iframe`, and `link` tags, with the `href`,
`action`, and `src` attributes. See the [link extractor reference](../reference/link-extractor.md)
for every option.

### Extract links from HTML that you already have

`LinkExtractorService.extractLinks(html, config)` returns the raw URLs. It does not resolve,
validate, or filter them, so resolve each one against the page URL:

```typescript
import { Effect } from 'effect';
import { LinkExtractorService } from '@jambudipa/spider';

const html = '<main><a href="/products/1">One</a><a href="/about">About</a></main>';

const program = Effect.gen(function* () {
  const extractor = yield* LinkExtractorService;
  const result = yield* extractor.extractLinks(html, {
    restrictCss: ['main a'],
    attrs: ['href'],
  });
  const absolute = result.links.map((link) => new URL(link, 'https://example.com/').href);
  console.log(absolute, result.extractionBreakdown);
}).pipe(Effect.provide(LinkExtractorService.layer));

Effect.runPromise(program);
```

### Pages that build their content with JavaScript

The spider extracts from the HTML that the server delivers. It does not run page scripts, so
content that a client-side application renders later is not in `pageData.html`. Use a browser
for those pages; see
[How to discover interaction-revealed requests](discover-interaction-revealed-requests.md) and
the [browser engine reference](../reference/browser-engine.md).

## Related

- [Page data reference](../reference/page-data.md) — every `PageData` field.
- [Spider reference](../reference/spider.md) — `crawl` options, including `extractData` and
  `linkExtractorConfig`.
- [Link extractor reference](../reference/link-extractor.md) — `LinkExtractorConfig` and
  `LinkExtractionResult`.
- [Web scraping concepts](../explanation/web-scraping-concepts.md) — selectors, static and
  rendered content.
