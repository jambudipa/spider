---
title: Middleware reference
doc-type: reference
sources: [src/lib/Middleware/SpiderMiddleware.ts, src/lib/Middleware/types.ts, src/lib/api-facades.ts]
---

# Middleware reference

> **TL;DR:** The middleware module defines a request, response and exception pipeline. `MiddlewareManager` runs an array of `SpiderMiddleware` values over a `SpiderRequest` or `SpiderResponse`. Four supplied services build ready-made middleware for rate limiting, logging, a User-Agent header and statistics. `SpiderService` does not run this pipeline, and `makeSpiderConfig` has no middleware option, so the caller runs the pipeline itself.

## Imports

All items come from the package entry point.

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | Values: `MiddlewareManager`, `RateLimitMiddleware`, `LoggingMiddleware`, `UserAgentMiddleware`, `StatsMiddleware` |
| `@jambudipa/spider` | Types only: `SpiderMiddleware`, `SpiderRequest`, `SpiderResponse`, `IMiddlewareManager`, `IRateLimitMiddleware`, `ILoggingMiddleware`, `IUserAgentMiddleware`, `IStatsMiddleware`, `ISpider`, `ISpiderScheduler` |

`SpiderRequest` and `SpiderResponse` are classes in the source, but the entry point exports them with `export type`. A consumer can name the types and call instance methods on values it receives. A consumer cannot call `new SpiderRequest(...)`, `SpiderRequest.fromTask(...)` or `SpiderResponse.fromPageData(...)` through `@jambudipa/spider`.

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`SpiderMiddleware`](#spidermiddleware) | Interface | One pipeline stage with optional request, response and exception hooks. |
| [`SpiderRequest`](#spiderrequest) | Data class (type export) | Immutable request value: crawl task, optional headers, optional metadata. |
| [`SpiderResponse`](#spiderresponse) | Data class (type export) | Immutable response value: page data, optional status, headers and metadata. |
| [`MiddlewareManager`](#middlewaremanager) | Effect service | Runs an ordered middleware array over requests, responses and exceptions. |
| [`RateLimitMiddleware`](#ratelimitmiddleware) | Effect service | Builds middleware that delays requests per domain. |
| [`LoggingMiddleware`](#loggingmiddleware) | Effect service | Builds middleware that writes Effect log records. |
| [`UserAgentMiddleware`](#useragentmiddleware) | Effect service | Builds middleware that sets the `User-Agent` header. |
| [`StatsMiddleware`](#statsmiddleware) | Effect service | Builds middleware that counts requests, responses, bytes and exceptions. |
| [`IMiddlewareManager`, `IRateLimitMiddleware`, `ILoggingMiddleware`, `IUserAgentMiddleware`, `IStatsMiddleware`](#middleware-facade-interfaces) | Interfaces | Plain descriptions of the service shapes above. |
| [`ISpider`, `ISpiderScheduler`](#facade-interfaces) | Interfaces | Plain descriptions of the spider and scheduler service shapes. |

## SpiderMiddleware

One stage in the pipeline. Every hook is optional. A missing hook passes its input through unchanged.

<!-- snippet-check: context
{
  "before": [
    "import { MiddlewareError, SpiderRequest, SpiderResponse } from '@jambudipa/spider'",
    "import { Effect, Option } from 'effect'"
  ]
}
-->
```ts
interface SpiderMiddleware {
  processRequest?: (
    request: SpiderRequest
  ) => Effect.Effect<SpiderRequest, MiddlewareError>;
  processResponse?: (
    response: SpiderResponse,
    request: SpiderRequest
  ) => Effect.Effect<SpiderResponse, MiddlewareError>;
  processException?: (
    error: Error,
    request: SpiderRequest
  ) => Effect.Effect<Option.Option<SpiderResponse>, MiddlewareError>;
}
```

| Hook | Receives | Returns | Contract |
| --- | --- | --- | --- |
| `processRequest` | The request from the previous stage | The request for the next stage | Runs before the fetch. |
| `processResponse` | The response from the previous stage, and the original request | The response for the next stage | Runs after the fetch. |
| `processException` | The error, and the request that caused it | `Option.some(response)` to recover, `Option.none()` to let the error continue | Runs after a failure. |

**Failures:** a hook fails with `MiddlewareError` (see [Errors](./errors.md)). The failure ends the pipeline run.

```ts
import { Effect, Option } from 'effect';
import type { SpiderMiddleware, SpiderResponse } from '@jambudipa/spider';

export const headerMiddleware: SpiderMiddleware = {
  processRequest: (request) =>
    Effect.succeed(request.withHeaders({ 'X-Crawl': 'docs' })),
  processException: (error, request) =>
    Effect.gen(function* () {
      yield* Effect.logWarning(`${request.task.url}: ${error.message}`);
      return Option.none<SpiderResponse>();
    }),
};
```

## SpiderRequest

The request value that flows forward through the pipeline. It extends `Data.Class`, so it is immutable and has structural equality. Each `with…` method returns a new instance.

<!-- snippet-check: context
{
  "before": [
    "import { CrawlTask } from '@jambudipa/spider'",
    "import { Option } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class SpiderRequest {
  readonly task: CrawlTask;
  readonly headers: Option.Option<Record<string, string>>;
  readonly meta: Option.Option<Record<string, unknown>>;

  static fromTask(
    task: CrawlTask,
    headers?: Record<string, string>,
    meta?: Record<string, unknown>
  ): SpiderRequest;
  withHeaders(headers: Record<string, string>): SpiderRequest;
  withMeta(meta: Record<string, unknown>): SpiderRequest;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `task` | `CrawlTask` | The URL and depth to crawl. `CrawlTask` has `url`, `depth`, and optional `fromUrl`, `metadata` and `extractData`. |
| `headers` | `Option<Record<string, string>>` | HTTP headers for the request. `Option.none()` when no headers are set. |
| `meta` | `Option<Record<string, unknown>>` | Free-form data for middleware. |

| Member | Contract |
| --- | --- |
| `fromTask(task, headers?, meta?)` | Builds a request. An absent `headers` or `meta` becomes `Option.none()`. Not reachable through the package entry point, because the class is a type-only export. |
| `withHeaders(headers)` | Merges `headers` over the current headers. A key in `headers` replaces the same key. |
| `withMeta(meta)` | Merges `meta` over the current metadata. |

```ts
import { Option } from 'effect';
import type { SpiderRequest } from '@jambudipa/spider';

export const tagRequest = (request: SpiderRequest): SpiderRequest =>
  request.withHeaders({ Accept: 'text/html' }).withMeta({ source: 'seed' });

export const readHeaders = (request: SpiderRequest) =>
  Option.getOrElse(request.headers, () => ({}));
```

## SpiderResponse

The response value that flows backward through the pipeline. It extends `Data.Class`, so it is immutable and has structural equality.

<!-- snippet-check: context
{
  "before": [
    "import { PageData } from '@jambudipa/spider'",
    "import { Option } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class SpiderResponse {
  readonly pageData: PageData;
  readonly statusCode: Option.Option<number>;
  readonly headers: Option.Option<Record<string, string>>;
  readonly meta: Option.Option<Record<string, unknown>>;

  static fromPageData(
    pageData: PageData,
    statusCode?: number,
    headers?: Record<string, string>,
    meta?: Record<string, unknown>
  ): SpiderResponse;
  withPageData(pageData: PageData): SpiderResponse;
  withMeta(meta: Record<string, unknown>): SpiderResponse;
  isSuccessful(): boolean;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `pageData` | `PageData` | The extracted page. See [Page data](./page-data.md). |
| `statusCode` | `Option<number>` | The HTTP status, when known. |
| `headers` | `Option<Record<string, string>>` | The HTTP response headers, when known. |
| `meta` | `Option<Record<string, unknown>>` | Free-form data from middleware. |

| Member | Contract |
| --- | --- |
| `fromPageData(pageData, statusCode?, headers?, meta?)` | Builds a response. Absent arguments become `Option.none()`. Not reachable through the package entry point. |
| `withPageData(pageData)` | Returns a copy with new page data. |
| `withMeta(meta)` | Merges `meta` over the current metadata. |
| `isSuccessful()` | `true` for a status from 200 to 299. Also `true` when `statusCode` is `Option.none()`. |

```ts
import type { PageData, SpiderResponse } from '@jambudipa/spider';

export const annotate = (response: SpiderResponse, pageData: PageData): SpiderResponse =>
  response.isSuccessful()
    ? response.withPageData(pageData).withMeta({ checked: true })
    : response;
```

## MiddlewareManager

An Effect service that runs a middleware array. Service key: `@jambudipa.io/MiddlewareManager`.

<!-- snippet-check: skip signature shorthand: service shape written as a bare object type -->
```ts
class MiddlewareManager {
  static readonly layer: Layer.Layer<MiddlewareManager>;
}

// Service shape
{
  processRequest(
    request: SpiderRequest,
    middlewares: SpiderMiddleware[]
  ): Effect.Effect<SpiderRequest, MiddlewareError>;
  processResponse(
    response: SpiderResponse,
    request: SpiderRequest,
    middlewares: SpiderMiddleware[]
  ): Effect.Effect<SpiderResponse, MiddlewareError>;
  processException(
    error: Error,
    request: SpiderRequest,
    middlewares: SpiderMiddleware[]
  ): Effect.Effect<Option.Option<SpiderResponse>, MiddlewareError>;
}
```

| Method | Order | Result |
| --- | --- | --- |
| `processRequest` | First to last | Each stage receives the output of the previous stage. |
| `processResponse` | Last to first | Each stage receives the output of the previous stage and the original request. |
| `processException` | Last to first | The first `Option.some` recovery. Once a hook recovers, the hooks of earlier-listed middleware do not run. A middleware without the hook is skipped. When no hook recovers, the result is `Option.none()`. |

**Requirements:** `MiddlewareManager.layer` has no requirements.

```ts
import { Effect, Layer, Option } from 'effect';
import {
  MiddlewareManager,
  UserAgentMiddleware,
  type SpiderRequest,
} from '@jambudipa/spider';

export const prepare = (request: SpiderRequest) =>
  Effect.gen(function* () {
    const manager = yield* MiddlewareManager;
    const userAgent = yield* UserAgentMiddleware;
    const middlewares = [userAgent.create('MyBot/1.0 (+https://example.com/bot)')];

    const outgoing = yield* manager.processRequest(request, middlewares);
    return Option.getOrUndefined(outgoing.headers); // { 'User-Agent': 'MyBot/1.0 (+https://example.com/bot)' }
  }).pipe(
    Effect.provide(Layer.mergeAll(MiddlewareManager.layer, UserAgentMiddleware.layer))
  );
```

## RateLimitMiddleware

An Effect service whose `create` method builds a request-only middleware. Service key: `@jambudipa.io/RateLimitMiddleware`. All middleware that one service instance creates share the same per-domain counters.

<!-- snippet-check: context
{
  "before": [
    "import type { SpiderMiddleware } from '@jambudipa/spider'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
create(config: {
  maxConcurrentRequests: number;
  maxRequestsPerSecondPerDomain: number;
  requestDelayMs?: number;
}): SpiderMiddleware;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `maxConcurrentRequests` | `number` | Yes | None | Accepted, but the middleware does not read it. |
| `maxRequestsPerSecondPerDomain` | `number` | Yes | None | Maximum requests for one hostname in a one-second window. When the count reaches this value, the middleware sleeps until the window ends, then starts a new window. |
| `requestDelayMs` | `number` | No | None | Milliseconds to sleep before each request. `0` or absent means no fixed delay. |

**Returns:** a `SpiderMiddleware` with `processRequest` only. The hook returns the request unchanged and writes a debug log record with the window count.

**Requirements:** `RateLimitMiddleware.layer` has no requirements.

```ts
import { Effect } from 'effect';
import { RateLimitMiddleware } from '@jambudipa/spider';

const rateLimit = Effect.gen(function* () {
  const rateLimiter = yield* RateLimitMiddleware;
  return rateLimiter.create({
    maxConcurrentRequests: 5,
    maxRequestsPerSecondPerDomain: 2,
    requestDelayMs: 250,
  });
}).pipe(Effect.provide(RateLimitMiddleware.layer));
```

## LoggingMiddleware

An Effect service whose `create` method builds middleware that writes records through the Effect `Logger`. Service key: `@jambudipa.io/LoggingMiddleware`. See [How to observe crawl events and logs](../how-to/observe-crawl-events-and-logs.md) to route those records.

<!-- snippet-check: context
{
  "before": [
    "import type { SpiderMiddleware } from '@jambudipa/spider'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
create(config?: {
  logRequests?: boolean;
  logResponses?: boolean;
  logErrors?: boolean;
  logLevel?: 'debug' | 'info' | 'warn' | 'error';
}): SpiderMiddleware;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `logRequests` | `boolean` | No | `true` | Log `Processing request: <url> (depth: <n>)`. |
| `logResponses` | `boolean` | No | `true` | Log `Received response: <url> (status: …, size: <n> bytes)`. The size is the length of `pageData.html`. |
| `logErrors` | `boolean` | No | `true` | Log `Error processing request: <url> - <message>`. |
| `logLevel` | `'debug' \| 'info' \| 'warn' \| 'error'` | No | `'info'` | Level for request and response records. Error records always use the error level. |

**Returns:** a `SpiderMiddleware` with all three hooks. Each hook returns its input unchanged; `processException` returns `Option.none()`.

**Requirements:** `LoggingMiddleware.layer` has no requirements.

```ts
import { Effect } from 'effect';
import { LoggingMiddleware } from '@jambudipa/spider';

const logging = Effect.gen(function* () {
  const logger = yield* LoggingMiddleware;
  return logger.create({ logResponses: false, logLevel: 'debug' });
}).pipe(Effect.provide(LoggingMiddleware.layer));
```

## UserAgentMiddleware

An Effect service whose `create` method builds middleware that sets one header. Service key: `@jambudipa.io/UserAgentMiddleware`.

<!-- snippet-check: context
{
  "before": [
    "import type { SpiderMiddleware } from '@jambudipa/spider'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
create(userAgent: string): SpiderMiddleware;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `userAgent` | `string` | Yes | None | Value for the `User-Agent` header. It replaces an existing `User-Agent` header with the same key. |

**Returns:** a `SpiderMiddleware` with `processRequest` only.

**Requirements:** `UserAgentMiddleware.layer` has no requirements.

```ts
import { Effect } from 'effect';
import { UserAgentMiddleware } from '@jambudipa/spider';

const userAgent = Effect.gen(function* () {
  const service = yield* UserAgentMiddleware;
  return service.create('MyBot/1.0 (+https://example.com/bot)');
}).pipe(Effect.provide(UserAgentMiddleware.layer));
```

## StatsMiddleware

An Effect service whose `create` method builds a counting middleware and a reader for its counters. Service key: `@jambudipa.io/StatsMiddleware`. Each `create` call has its own counters. The runtime clock starts when the layer builds, not when `create` runs.

<!-- snippet-check: context
{
  "before": [
    "import type { SpiderMiddleware } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "interface __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
create(): {
  middleware: SpiderMiddleware;
  getStats: () => Effect.Effect<Record<string, number>>;
};
```

| Counter key | Incremented when |
| --- | --- |
| `requests_processed` | A request passes `processRequest`. |
| `requests_depth_<n>` | A request at depth `n` passes `processRequest`. |
| `responses_received` | A response passes `processResponse`. |
| `status_<code>` | A response with that status code passes. |
| `responses_success` | The status code is 200 to 299. |
| `responses_error` | The status code is 400 or higher. |
| `bytes_downloaded` | A response passes; the increment is the length of `pageData.html`. |
| `exceptions` | An error reaches this middleware's `processException`. A recovery by a later-listed middleware stops the error before it arrives. |
| `exception_<ConstructorName>` | An error of that constructor passes. |
| `runtime_seconds` | Always present in `getStats()`; seconds since the layer built. |

A counter key is absent until its first increment.

**Requirements:** `StatsMiddleware.layer` has no requirements.

```ts
import { Effect, Layer } from 'effect';
import { MiddlewareManager, StatsMiddleware, type SpiderRequest } from '@jambudipa/spider';

export const countRequest = (request: SpiderRequest) =>
  Effect.gen(function* () {
    const manager = yield* MiddlewareManager;
    const statsService = yield* StatsMiddleware;
    const { middleware, getStats } = statsService.create();

    yield* manager.processRequest(request, [middleware]);

    const stats = yield* getStats();
    return stats.requests_processed; // 1
  }).pipe(
    Effect.provide(Layer.mergeAll(MiddlewareManager.layer, StatsMiddleware.layer))
  );
```

## Middleware facade interfaces

These type-only interfaces describe the service shapes without the Effect service machinery. They exist for documentation and for typing a value; no export implements them by declaration.

| Interface | Describes | Difference from the service |
| --- | --- | --- |
| `IMiddlewareManager` | [`MiddlewareManager`](#middlewaremanager) | `processException` returns `Effect<SpiderResponse \| null, MiddlewareError>`. The service returns `Option<SpiderResponse>`. |
| `IRateLimitMiddleware` | [`RateLimitMiddleware`](#ratelimitmiddleware) | None. |
| `ILoggingMiddleware` | [`LoggingMiddleware`](#loggingmiddleware) | None. |
| `IUserAgentMiddleware` | [`UserAgentMiddleware`](#useragentmiddleware) | None. |
| `IStatsMiddleware` | [`StatsMiddleware`](#statsmiddleware) | None. |

## Facade interfaces

`api-facades.ts` also declares two type-only interfaces for other modules.

| Interface | Describes | Contract |
| --- | --- | --- |
| `ISpider` | The crawl service | `crawl(urlString, sink): Effect<{ totalPages: number; completed: boolean }, Error>` and `getVisitedUrls(): Effect<string[]>`. `SpiderService` has no `getVisitedUrls`. This is a reduced view; the full contract of `SpiderService` is in [Spider](./spider.md). |
| `ISpiderScheduler` | The scheduler service | `configurePersistence`, `clearPersistence`, `enqueue`, `dequeue`, `size`, `isEmpty`, `getState`, `restoreFromState` and `restore`. The facade declares `getState(): Effect<SpiderState>` with no error; the service can fail with `ConfigurationError`. See [Scheduler](./scheduler.md). |

## Related pages

- [Spider](./spider.md)
- [Errors](./errors.md)
- [How to observe crawl events and logs](../how-to/observe-crawl-events-and-logs.md)
- [Architecture](../explanation/architecture.md)
