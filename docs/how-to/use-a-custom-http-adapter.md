---
title: How to use a custom HTTP adapter
doc-type: how-to
sources: [src/lib/HttpAdapter/, src/lib/Config/SpiderConfig.service.ts, src/lib/Scraper/Scraper.service.ts]
---

# How to use a custom HTTP adapter

> **TL;DR:** Write an object with a `fetch` method that returns an `Effect` of
> `HttpAdapterResponse` or `HttpAdapterError`, and pass it as `httpAdapter` to
> `makeSpiderConfig`. Pass a function instead to choose an adapter per request.
> The adapter must honour `request.timeoutMs` and stay cancellable.

## When you need this

Use a custom adapter when the built-in fetcher (`defaultUndiciAdapter`, which wraps
Node's `globalThis.fetch`) cannot reach a site. The usual case is an anti-bot CDN that
rejects the TLS handshake of Node's fetch. A TLS-impersonating client, a sidecar
service, or a proxy can then do the fetch. The rest of the crawl (scheduling,
robots.txt, link extraction, retry) stays the same.

You also need an adapter when you want HTTP 5xx or 429 responses to be retried. The
built-in adapter returns every status code as a success. See
[Fail on 5xx to opt into retries](#fail-on-5xx-to-opt-into-retries).

## Prerequisites

- A working crawl with `SpiderService`, `SpiderConfig` and a `SpiderEventSink`
  layer. See [Getting started](../tutorials/getting-started.md).
- A fetch library that accepts an `AbortSignal`, or that you can cancel in some
  other way.

## Steps

### 1. Write the adapter

An adapter is an object with one method, `fetch`. The spider calls it once for each
page fetch with an `HttpAdapterRequest`:

| Field       | Meaning                                                                                 |
| ----------- | --------------------------------------------------------------------------------------- |
| `url`       | The URL to fetch.                                                                       |
| `userAgent` | The user agent that the spider's `userAgentStrategy` resolved for this request.         |
| `timeoutMs` | The hard deadline. The spider currently passes 30 000 ms.                               |
| `headers`   | Optional extra headers. Reserved; the spider does not populate it today.                |
| `requestId` | A per-request id for your own logs and correlation.                                     |

This example wraps `globalThis.fetch`. Replace the `try` body with your own client:

```typescript
import { type HttpAdapter, type HttpAdapterError } from '@jambudipa/spider';
import { Duration, Effect, Option } from 'effect';

export const myAdapter: HttpAdapter = {
  fetch: (request) =>
    Effect.tryPromise({
      // `signal` is aborted when the fiber is interrupted.
      try: (signal) =>
        globalThis.fetch(request.url, {
          headers: { ...(request.headers ?? {}), 'User-Agent': request.userAgent },
          signal,
        }),
      catch: (cause): HttpAdapterError => ({
        kind: 'other',
        message: `Fetch failed for ${request.url}`,
        cause,
      }),
    }).pipe(
      Effect.timeoutOption(Duration.millis(request.timeoutMs)),
      Effect.flatMap(
        Option.match({
          onNone: () =>
            Effect.fail<HttpAdapterError>({
              kind: 'timeout',
              message: `Timed out after ${request.timeoutMs}ms`,
            }),
          onSome: (response) =>
            Effect.tryPromise({
              try: async () => {
                const headers: Record<string, string> = {};
                response.headers.forEach((value, key) => {
                  headers[key] = value;
                });
                return {
                  url: response.url,
                  statusCode: response.status,
                  headers,
                  body: await response.text(),
                };
              },
              catch: (cause): HttpAdapterError => ({
                kind: 'other',
                message: `Failed to read body from ${request.url}`,
                cause,
              }),
            }),
        })
      )
    ),
};
```

Keep these points of the contract:

- **Honour `timeoutMs`.** The spider does not add its own timeout around the adapter.
  An adapter that ignores the deadline can hang a worker until `stopMode: 'interrupt'`
  cancels it.
- **Stay cancellable.** Use `Effect.tryPromise` with the `signal` it gives you, so that
  fiber interruption aborts the underlying request.
- **Return the decoded body as a string.** The spider reads the full body into memory.
- **Use lower-case header keys.** The spider reads `content-type` from `headers`. A
  response whose content type is set and is not HTML, XHTML or `text/*` fails with a
  `ContentTypeError` after the adapter returns.
- **Use a `PageFetchErrorKind` for `kind`.** The values are `timeout`, `dns`,
  `http_4xx`, `http_429`, `http_5xx`, `connection_refused` and `other`. Use `other`
  with a clear `message` for a failure that no other kind covers. When you omit
  `statusCode` on an `http_*` kind, the spider uses 400, 429 or 500.

### 2. Put the adapter in the configuration

<!-- snippet-check: context
{
  "before": [
    "import { HttpAdapter } from '@jambudipa/spider'",
    "declare const myAdapter: HttpAdapter"
  ]
}
-->
```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

export const config = makeSpiderConfig({
  maxPages: 50,
  httpAdapter: myAdapter,
});
```

Provide the configuration as usual. Every page fetch now goes through `myAdapter`:

<!-- snippet-check: context
{
  "before": [
    "import { makeSpiderConfig } from '@jambudipa/spider'",
    "declare const config: ReturnType<typeof makeSpiderConfig>"
  ]
}
-->
```typescript
import {
  CrawlResult,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
} from '@jambudipa/spider';
import { Effect, Layer, Sink } from 'effect';

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl(
    'https://example.com',
    Sink.forEach((result: CrawlResult) =>
      Effect.sync(() => {
        if (CrawlResult.isOk(result)) console.log(result.pageData.url);
      })
    )
  );
});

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

When you omit `httpAdapter`, the spider uses `defaultUndiciAdapter`.

## Variations

### Choose an adapter per host

Pass an `HttpAdapterSelector`, a function from the request to an adapter. The spider
calls it synchronously for every request. This example sends two hosts to the custom
adapter and keeps the built-in adapter for the rest of the crawl:

<!-- snippet-check: context
{
  "before": [
    "import { HttpAdapter } from '@jambudipa/spider'",
    "declare const myAdapter: HttpAdapter"
  ]
}
-->
```typescript
import {
  defaultUndiciAdapter,
  makeSpiderConfig,
  type HttpAdapterSelector,
} from '@jambudipa/spider';

const promoted = new Set(['example.com', 'shop.example.org']);

export const httpAdapter: HttpAdapterSelector = (request) =>
  promoted.has(new URL(request.url).hostname.replace(/^www\./, ''))
    ? myAdapter
    : defaultUndiciAdapter;

export const selectorConfig = makeSpiderConfig({ httpAdapter });
```

A selector that throws, or that returns something without a callable `fetch`, does
not crash the worker. That request fails with kind `other`, and the message says what
went wrong. The failure then goes through the normal retry and error path.

### Fail on 5xx to opt into retries

`defaultUndiciAdapter` returns 4xx and 5xx responses as successes, so the spider parses
them into `PageData`. The `http_5xx` and `http_429` keys in `fetchRetry.retryOn` match
only when an adapter fails with those kinds. Wrap any adapter to turn those statuses
into errors:

```typescript
import {
  defaultUndiciAdapter,
  makeSpiderConfig,
  type HttpAdapter,
  type HttpAdapterError,
} from '@jambudipa/spider';
import { Effect } from 'effect';

export const failOn5xx = (inner: HttpAdapter): HttpAdapter => ({
  fetch: (request) =>
    inner.fetch(request).pipe(
      Effect.flatMap((response) =>
        response.statusCode >= 500
          ? Effect.fail<HttpAdapterError>({
              kind: 'http_5xx',
              message: `HTTP ${response.statusCode} from ${request.url}`,
              statusCode: response.statusCode,
            })
          : response.statusCode === 429
            ? Effect.fail<HttpAdapterError>({
                kind: 'http_429',
                message: `HTTP 429 from ${request.url}`,
                statusCode: 429,
              })
            : Effect.succeed(response)
      )
    ),
});

export const retryingConfig = makeSpiderConfig({
  httpAdapter: failOn5xx(defaultUndiciAdapter),
  fetchRetry: {
    maxAttempts: 4,
    baseBackoffMs: 1000,
    retryOn: ['timeout', 'http_5xx', 'http_429'],
  },
});
```

The default `fetchRetry.retryOn` already contains `http_5xx` and `http_429`, so the
explicit `fetchRetry` here only raises `maxAttempts`. When every attempt fails, the sink
receives a `CrawlResultError` with `error.kind` `http_5xx` or `http_429`, not a
`PageData` for the error page.

### A slow adapter

A TLS-impersonating client or a sidecar can take much longer per attempt than the
built-in adapter. Raise `staleWorkerThresholdMs` and set `workerHeartbeatMode:
'per-attempt'`, so that long retry chains are not reported as dead workers. See
[How to tune worker health](tune-worker-health.md).

## Related

- [HTTP adapter reference](../reference/http-adapter.md): the full contract types.
- [Configuration reference](../reference/configuration.md): `httpAdapter` and `fetchRetry`.
- [How to retry failed domains](retry-failed-domains.md): the retry options that read
  the adapter's error kinds.
- [About the retry layers](../explanation/retry-layers.md): why the built-in adapter
  returns 5xx as a success.
