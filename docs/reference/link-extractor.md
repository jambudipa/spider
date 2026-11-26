---
title: Link extractor
doc-type: reference
sources: [src/lib/LinkExtractor/LinkExtractor.service.ts, src/lib/LinkExtractor/index.ts]
---

# Link extractor

> **TL;DR:** `LinkExtractorService.extractLinks` reads raw URL strings out of an HTML string
> by tag, attribute, and optional CSS selector. It does not resolve, validate, filter, or
> deduplicate the URLs. It returns the URLs with element counts, and fails with
> `LinkExtractionError` when the HTML parser or a selector throws.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `LinkExtractorService`, `LinkExtractorServiceLayer`, `LinkExtractionError` |
| `@jambudipa/spider` (types only) | `LinkExtractorConfig`, `LinkExtractionResult`, `LinkExtractorServiceInterface` |

The package has no subpath export for this module. Import it from `@jambudipa/spider`.

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`LinkExtractorConfig`](#linkextractorconfig) | interface | Which elements and attributes to read |
| [`LinkExtractionResult`](#linkextractionresult) | interface | Extracted URLs and counts |
| [`LinkExtractionError`](#linkextractionerror) | error | Extraction threw |
| [`LinkExtractorServiceInterface`](#linkextractorserviceinterface) | interface | The `extractLinks` operation |
| [`LinkExtractorService`](#linkextractorservice) | service key | Effect service tag |
| [`LinkExtractorServiceLayer`](#linkextractorservicelayer) | layer | Default layer |

## LinkExtractorConfig

Which elements and attributes to read URLs from. Every field is optional.

```ts
interface LinkExtractorConfig {
  readonly restrictCss?: string[];
  readonly tags?: string[];
  readonly attrs?: string[];
  readonly extractFromInputs?: boolean;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `restrictCss` | `string[]` | No | `[]` | CSS selectors. When non-empty, only elements that match these selectors are read, and `tags` is ignored. |
| `tags` | `string[]` | No | `['a', 'area', 'form', 'frame', 'iframe', 'link']` | Tag names to read when `restrictCss` is empty. |
| `attrs` | `string[]` | No | `['href', 'action', 'src']` | Attributes to read a URL from. |
| `extractFromInputs` | `boolean` | No | `false` | Also reads `<input type="hidden">` elements whose `name` contains `url`, `redirect`, or `next` (case-insensitive) and whose `value` is not blank. |

The service merges the supplied object over the defaults with a shallow spread. A supplied
array replaces the default array; it does not add to it.

Extraction reads elements in one of two modes:

| Mode | When | Elements read | Counted in `totalElementsProcessed` |
| --- | --- | --- | --- |
| Selector | `restrictCss` is non-empty | Each element that matches a selector, for each attribute in `attrs` | Each attribute that yields a URL |
| Tag | `restrictCss` is empty | Each element that matches `tag[attr]`, for each pair of `tags` and `attrs` | Each matched element, including those whose value is blank |

In both modes, attribute values are trimmed, and a blank value yields no URL. An element
that matches more than one selector or pair yields its URL more than once.

## LinkExtractionResult

```ts
interface LinkExtractionResult {
  readonly links: string[];
  readonly totalElementsProcessed: number;
  readonly extractionBreakdown: Record<string, number>;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `links` | `string[]` | Raw, trimmed attribute values in extraction order. They can be relative URLs, fragments, or any other string. Not deduplicated. |
| `totalElementsProcessed` | `number` | Count of elements or attributes examined, as the mode table above defines. |
| `extractionBreakdown` | `Record<string, number>` | Number of URLs per element type. Keys are the tag string from `tags` in tag mode, the lower-case tag name in selector mode, and `'input'` for hidden inputs. |

## LinkExtractionError

The extraction threw, for example on an invalid selector in `restrictCss`.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'"
  ]
}
-->
```ts
class LinkExtractionError extends Data.TaggedError('LinkExtractionError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
```

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'LinkExtractionError'` | Discriminant. |
| `message` | `string` | `'Failed to extract links from HTML: '` followed by the thrown error's message. |
| `cause` | `unknown` | Optional. The thrown value. |

## LinkExtractorServiceInterface

<!-- snippet-check: context
{
  "before": [
    "import { LinkExtractionError, LinkExtractionResult, LinkExtractorConfig } from '@jambudipa/spider'",
    "import { Effect } from 'effect'"
  ]
}
-->
```ts
interface LinkExtractorServiceInterface {
  extractLinks: (
    html: string,
    config?: LinkExtractorConfig
  ) => Effect.Effect<LinkExtractionResult, LinkExtractionError>;
}
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `html` | `string` | Yes | — | The HTML document or fragment. Parsed with cheerio. |
| `config` | `LinkExtractorConfig` | No | The defaults in [`LinkExtractorConfig`](#linkextractorconfig) | Selects the elements and attributes to read. |

**Returns:** a [`LinkExtractionResult`](#linkextractionresult). The operation does not
resolve relative URLs, validate URLs, apply domain or pattern filters, or canonicalise URLs.

**Failures:** [`LinkExtractionError`](#linkextractionerror).

**Requirements:** none.

## LinkExtractorService

The Effect service key. Its identifier is `'@jambudipa.io/LinkExtractorService'`. The
service has no dependencies and no configuration.

<!-- snippet-check: skip signature shorthand: abbreviated Context.Service header without the service key -->
```ts
class LinkExtractorService extends Context.Service<LinkExtractorService>() {
  static readonly layer: Layer.Layer<LinkExtractorService>;
}
```

```ts
import { LinkExtractorService } from '@jambudipa/spider';
import { Effect } from 'effect';

const html = `
  <div class="content"><a href="/articles/1">One</a><a href="#top">Top</a></div>
  <form action="/search"></form>
`;

const program = Effect.gen(function* () {
  const extractor = yield* LinkExtractorService;
  const all = yield* extractor.extractLinks(html);
  // all.links: ['/articles/1', '#top', '/search']
  // all.extractionBreakdown: { a: 2, form: 1 }

  const content = yield* extractor.extractLinks(html, {
    restrictCss: ['.content a'],
    attrs: ['href'],
  });
  // content.links: ['/articles/1', '#top']

  const absolute = content.links.map((link) => new URL(link, 'https://example.com').href);
  return absolute;
}).pipe(Effect.provide(LinkExtractorService.layer));
```

## LinkExtractorServiceLayer

The default layer. It is the same value as `LinkExtractorService.layer`.

<!-- snippet-check: context
{
  "before": [
    "import { LinkExtractorService } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const LinkExtractorServiceLayer: Layer.Layer<LinkExtractorService>
```

## Related pages

- [How to extract data](../how-to/data-extraction.md)
- [Spider](./spider.md) documents `SpiderLinkExtractionOptions` for link extraction during a crawl.
- [URL deduplication](./url-deduplication.md) normalises and deduplicates extracted URLs.
- [Interaction discovery](./interaction-discovery.md) finds identities that are not in the markup.
