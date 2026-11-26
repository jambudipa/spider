---
title: HTTP adapter
doc-type: reference
sources: [src/lib/HttpAdapter/HttpAdapter.types.ts, src/lib/HttpAdapter/defaultUndiciAdapter.ts, src/lib/HttpAdapter/index.ts]
---

# HTTP adapter

> **TL;DR:** An `HttpAdapter` is the pluggable fetcher the spider calls for every page fetch.
> Set `httpAdapter` in `makeSpiderConfig` to one adapter, or to an `HttpAdapterSelector` that
> picks an adapter per request. Leave it unset and the spider uses `defaultUndiciAdapter`,
> which wraps `globalThis.fetch`.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | `defaultUndiciAdapter` (value) |
| `@jambudipa/spider` | `HttpAdapter`, `HttpAdapterRequest`, `HttpAdapterResponse`, `HttpAdapterError`, `HttpAdapterSelector` (type-only) |

| Export | Kind | Purpose |
| --- | --- | --- |
| [`HttpAdapter`](#httpadapter) | interface | The fetcher contract: one `fetch` method that returns an `Effect`. |
| [`HttpAdapterRequest`](#httpadapterrequest) | interface | The request the spider passes to `fetch`. |
| [`HttpAdapterResponse`](#httpadapterresponse) | interface | The fully read response an adapter returns. |
| [`HttpAdapterError`](#httpadaptererror) | interface | The structured failure an adapter returns. |
| [`HttpAdapterSelector`](#httpadapterselector) | type | A function that chooses an adapter for each request. |
| [`defaultUndiciAdapter`](#defaultundiciadapter) | constant | The built-in adapter over `globalThis.fetch`. |

## HttpAdapter

The fetcher contract. An implementation dispatches one request and returns either a response
or a structured error.

<!-- snippet-check: context
{
  "before": [
    "import { HttpAdapterError, HttpAdapterRequest, HttpAdapterResponse } from '@jambudipa/spider'",
    "import { Effect } from 'effect'"
  ]
}
-->
```ts
interface HttpAdapter {
  readonly fetch: (
    request: HttpAdapterRequest
  ) => Effect.Effect<HttpAdapterResponse, HttpAdapterError>;
}
```

| Member | Type | Contract |
| --- | --- | --- |
| `fetch` | `(request: HttpAdapterRequest) => Effect<HttpAdapterResponse, HttpAdapterError>` | Performs one request. The returned `Effect` must be cancellable so that `stopMode: 'interrupt'` can abort an in-flight fetch. An adapter over a promise-based library should use `Effect.tryPromise`, so that the injected `AbortSignal` reaches the underlying request. |

**Returns:** an `Effect` with no service requirements.

**Failures:** `HttpAdapterError`. Its `kind` feeds the spider's `fetchRetry.retryOn` policy.

**Requirements:** the adapter owns its timeout. It must honour `request.timeoutMs`; the spider
does not add a further `Effect.timeout` around the call.

The spider validates the configured value before each fetch. An object without a callable
`fetch` member does not crash the worker: the fetch fails with `kind: 'other'` and a
descriptive `message`, and the failure flows through the normal retry and classification path.

A defect inside `fetch` (an `Effect.die`, or a throw in a finalizer) does not end the worker
either. The page arrives in the sink as a `CrawlResultError` of `kind: 'other'` whose `message`
holds the pretty-printed cause. Effect does not retry a defect.

```ts
import { Effect } from 'effect';
import { defaultUndiciAdapter, type HttpAdapter, type HttpAdapterError } from '@jambudipa/spider';

// Turns 5xx responses into failures so that fetchRetry can retry them.
const strictStatusAdapter: HttpAdapter = {
  fetch: (req) =>
    defaultUndiciAdapter.fetch(req).pipe(
      Effect.flatMap((res) =>
        res.statusCode >= 500
          ? Effect.fail<HttpAdapterError>({
              kind: 'http_5xx',
              message: `HTTP ${res.statusCode} from ${res.url}`,
              statusCode: res.statusCode,
            })
          : Effect.succeed(res)
      )
    ),
};
```

## HttpAdapterRequest

The request that the spider passes to `HttpAdapter.fetch` on every page fetch. The spider
fills every required field.

```ts
interface HttpAdapterRequest {
  readonly url: string;
  readonly userAgent: string;
  readonly timeoutMs: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly requestId: string;
  readonly followRedirects?: boolean;
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `url` | `string` | Yes | The fully qualified URL to fetch. |
| `userAgent` | `string` | Yes | The User-Agent that the spider's `userAgentStrategy` resolved. |
| `timeoutMs` | `number` | Yes | Hard deadline in milliseconds. The adapter must abort when it passes. The scraper sends `30000`. |
| `headers` | `Readonly<Record<string, string>>` | No | Extra request headers, reserved for future use. The spider does not populate this field. |
| `requestId` | `string` | Yes | A per-request identifier for adapter logs and correlation. The scraper sends a random UUID. |
| `followRedirects` | `boolean` | No | `SpiderConfig.followRedirects`. When `false`, return a 3xx response as the response instead of following it. Absent means follow. |

```ts
import type { HttpAdapterRequest } from '@jambudipa/spider';

const request: HttpAdapterRequest = {
  url: 'https://example.com/',
  userAgent: 'MyBot/1.0',
  timeoutMs: 30_000,
  requestId: 'req-1',
};
```

## HttpAdapterResponse

The response an adapter returns. The body is fully read into memory; streaming is not part of
the contract.

```ts
interface HttpAdapterResponse {
  readonly url: string;
  readonly statusCode: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `url` | `string` | The final URL after redirects, as `Response.url` reports it. |
| `statusCode` | `number` | The HTTP status code. |
| `headers` | `Readonly<Record<string, string>>` | Response headers as a plain map with lower-case keys. Repeated values are joined with `', '`. |
| `body` | `string` | The decoded response body. |

```ts
import type { HttpAdapterResponse } from '@jambudipa/spider';

const response: HttpAdapterResponse = {
  url: 'https://example.com/',
  statusCode: 200,
  headers: { 'content-type': 'text/html' },
  body: '<html></html>',
};
```

## HttpAdapterError

The structured failure an adapter returns. It is a plain object, so an adapter author does not
need Effect to construct one.

<!-- snippet-check: context
{
  "before": [
    "import { PageFetchErrorKind } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface HttpAdapterError {
  readonly kind: PageFetchErrorKind;
  readonly message: string;
  readonly statusCode?: number;
  readonly cause?: unknown;
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `kind` | `PageFetchErrorKind` | Yes | One of `'timeout'`, `'dns'`, `'http_4xx'`, `'http_429'`, `'http_5xx'`, `'connection_refused'`, `'other'`. The spider's `fetchRetry.retryOn` keys match on this value. Report a failure outside these kinds, such as a TLS handshake failure, as `'other'`. |
| `message` | `string` | Yes | Diagnostic text that is safe for logs and crawl results. |
| `statusCode` | `number` | No | The HTTP status, present when `kind` is `'http_4xx'`, `'http_429'` or `'http_5xx'`. |
| `cause` | `unknown` | No | The original underlying error, if any. |

```ts
import type { HttpAdapterError } from '@jambudipa/spider';

const failure: HttpAdapterError = {
  kind: 'http_5xx',
  message: 'Upstream returned 503',
  statusCode: 503,
};
```

## HttpAdapterSelector

A function that chooses an adapter for each request. One configuration field therefore serves
both a global swap (return one adapter) and a per-domain swap (return one of several adapters
based on `request.url`).

<!-- snippet-check: context
{
  "before": [
    "import { HttpAdapter, HttpAdapterRequest } from '@jambudipa/spider'"
  ]
}
-->
```ts
type HttpAdapterSelector = (request: HttpAdapterRequest) => HttpAdapter;
```

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `request` | `HttpAdapterRequest` | Yes | The request about to be fetched. |

**Returns:** the `HttpAdapter` for this request. The spider calls the selector synchronously.

**Failures:** a selector that throws, or that returns a value without a callable `fetch`
member, does not crash the worker. The fetch fails with an `HttpAdapterError` of
`kind: 'other'`, and the failure goes through the normal retry pipeline.

```ts
import { defaultUndiciAdapter, makeSpiderConfig, type HttpAdapter, type HttpAdapterSelector } from '@jambudipa/spider';

declare const strictStatusAdapter: HttpAdapter;

const slowHosts = new Set(['example.com']);
const selector: HttpAdapterSelector = (req) =>
  slowHosts.has(new URL(req.url).hostname) ? strictStatusAdapter : defaultUndiciAdapter;

const config = makeSpiderConfig({ httpAdapter: selector });
```

## defaultUndiciAdapter

The built-in adapter. It wraps `globalThis.fetch` (Node's undici), and the spider uses it when
`httpAdapter` is undefined.

<!-- snippet-check: context
{
  "before": [
    "import { HttpAdapter } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const defaultUndiciAdapter: HttpAdapter;
```

Behaviour:

| Aspect | Behaviour |
| --- | --- |
| Timeout | Applies `request.timeoutMs` to the fetch. A `timeoutMs` that is not a positive finite number fails at once with `kind: 'other'`. |
| Cancellation | The `AbortSignal` from `Effect.tryPromise` reaches `fetch`, so fiber interruption releases the socket. |
| Body read | Reads the full body as text with a separate 10-second limit. When that limit passes, it cancels the body stream, logs a warning with `event: 'response_text_abort_triggered'`, and fails with `kind: 'timeout'`. |
| Redirects | Sends `redirect: 'manual'` when `request.followRedirects` is `false`, so a 3xx response comes back as the page; otherwise `redirect: 'follow'`. |
| Status codes | Returns every status, including 4xx and 5xx, as a successful `HttpAdapterResponse`. |
| Request headers | Sends `request.headers` first and `User-Agent: request.userAgent` last, so a `User-Agent` in `headers` is ignored. |
| Response headers | Flattens headers into a plain map. Joins all `Set-Cookie` values with `\n` under the key `set-cookie`. |
| Response URL | Forwards `Response.url` unchanged, including an empty string. |

**Failures:**

| `kind` | Condition |
| --- | --- |
| `'timeout'` | The fetch exceeded `timeoutMs`, the fetch was aborted, or the body read exceeded 10 seconds. |
| `'dns'` | The cause mentions `ENOTFOUND`, `ENONAME`, `WSAHOST_NOT_FOUND` or `getaddrinfo`. |
| `'connection_refused'` | The cause mentions `ECONNREFUSED`. |
| `'other'` | An invalid `timeoutMs`, a body read failure, or any other fetch rejection. |

The adapter never fails with `'http_4xx'`, `'http_429'` or `'http_5xx'`.

```ts
import { Effect } from 'effect';
import { defaultUndiciAdapter } from '@jambudipa/spider';

const program = defaultUndiciAdapter
  .fetch({
    url: 'https://example.com/',
    userAgent: 'MyBot/1.0',
    timeoutMs: 10_000,
    requestId: 'probe-1',
  })
  .pipe(
    Effect.tap((res) => Effect.log(`${res.statusCode} ${res.body.length} bytes`)),
    Effect.catch((error) => Effect.log(`fetch failed (${error.kind}): ${error.message}`))
  );
```

## Related pages

- [How to use a custom HTTP adapter](../how-to/use-a-custom-http-adapter.md)
- [Configuration reference](./configuration.md) — the `httpAdapter` and `fetchRetry` options
- [Scraper reference](./scraper.md) — the service that calls the adapter
- [Spider reference](./spider.md) — `PageFetchErrorKind` and crawl results
- [About the retry layers](../explanation/retry-layers.md)
