---
title: Errors
doc-type: reference
sources: [src/lib/errors/effect-errors.ts]
---

# Errors

> **TL;DR:** The shared error module exports 21 tagged error classes, the `AllSpiderErrors`
> union, the `SpiderError` base type, and three type guards. Every class extends
> `Data.TaggedError`, so each value carries a literal `_tag` that `Effect.catchTag` matches.
> Errors that belong to one service live on that service's page; the index at the end links
> them.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | All 21 error classes and the three guards as values. `SpiderError` and `AllSpiderErrors` as types only. |

## Summary

Every class takes one constructor argument: an object with the fields listed in its section.
The `_tag` equals the class name.

| Export | Kind | `_tag` | Raised through the public API by |
| --- | --- | --- | --- |
| [`SpiderError`](#spidererror) | type | `SpiderError` | Not raised. |
| [`NetworkError`](#networkerror) | class | `NetworkError` | [`ScraperService`](scraper.md), [`EnhancedHttpClient`](http-client.md), [`TokenExtractor`](http-client.md), [`WebScrapingEngine`](web-scraping-engine.md) |
| [`TimeoutError`](#timeouterror) | class | `TimeoutError` | [`EnhancedHttpClient`](http-client.md), [`TokenExtractor`](http-client.md), [`WebScrapingEngine`](web-scraping-engine.md) |
| [`RobotsTxtError`](#robotstxterror) | class | `RobotsTxtError` | Not surfaced. [`RobotsService`](robots.md) reports an unreachable `robots.txt` as the `robots-unavailable` verdict. |
| [`ResponseError`](#responseerror) | class | `ResponseError` | [`ScraperService`](scraper.md) |
| [`ParseError`](#parseerror) | class | `ParseError` | [`SpiderService.resume`](spider.md), [`EnhancedHttpClient`](http-client.md), [`TokenExtractor`](http-client.md), [`WebScrapingEngine`](web-scraping-engine.md) |
| [`ValidationError`](#validationerror) | class | `ValidationError` | [`parseUrl` and `normalizeUrl`](url-deduplication.md) |
| [`ConfigurationError`](#configurationerror) | class | `ConfigurationError` | [`SpiderSchedulerService.getState`](scheduler.md) |
| [`ConfigError`](#configerror) | class | `ConfigError` | [`makeSpiderConfig`](configuration.md) (thrown), [`SpiderService.resume`](spider.md), [`WorkerHealthMonitor.WithThreshold`](worker-health.md) |
| [`MiddlewareError`](#middlewareerror) | class | `MiddlewareError` The error type of the [`SpiderMiddleware`](middleware.md) contract; middleware implementations raise it. |
| [`FileSystemError`](#filesystemerror) | class | `FileSystemError` | Not raised. |
| [`PersistenceError`](#persistenceerror) | class | `PersistenceError` | Not raised. Resumability fails with [`ResumabilityError`](resumability.md). |
| [`ContentTypeError`](#contenttypeerror) | class | `ContentTypeError` | [`ScraperService`](scraper.md) |
| [`RequestAbortError`](#requestaborterror) | class | `RequestAbortError` | [`ScraperService`](scraper.md) |
| [`AdapterNotInitialisedError`](#adapternotinitialisederror) | class | `AdapterNotInitialisedError` | Not raised through an exported API. |
| [`BrowserError`](#browsererror) | class | `BrowserError` | [`BrowserEngineService`](browser-engine.md) |
| [`BrowserCleanupError`](#browsercleanuperror) | class | `BrowserCleanupError` | Not raised through an exported API. |
| [`PageError`](#pageerror) | class | `PageError` | [`BrowserEngineService`](browser-engine.md) |
| [`StateError`](#stateerror) | class | `StateError` | [`SpiderService.resume`](spider.md) |
| [`SessionError`](#sessionerror) | class | `SessionError` | Not raised. See the section for the session store's own class. |
| [`CrawlError`](#crawlerror) | class | `CrawlError` | Not raised. |
| [`QueueError`](#queueerror) | class | `QueueError` | Not raised. |
| [`AllSpiderErrors`](#allspidererrors) | type | — | — |
| [`isSpiderError`](#isspidererror) | function | — | — |
| [`isNetworkError`](#isnetworkerror) | function | — | — |
| [`isBrowserError`](#isbrowsererror) | function | — | — |

A crawl does not fail its Effect when a page fetch fails. The spider reports that failure as a
`CrawlResultError` value in the sink, with a `PageFetchErrorKind`. See [Spider](spider.md).

## SpiderError

The generic base error for an operation that failed. The package exports it as a type only, so
consumer code cannot construct it or use it with `instanceof`. Use
[`isSpiderError`](#isspidererror) to test for it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class SpiderError extends Data.TaggedError('SpiderError')<{
  readonly operation: string;
  readonly details?: unknown;
  readonly cause?: unknown;
}>
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `operation` | `string` | Yes | Name of the failed operation. |
| `details` | `unknown` | No | Extra context, rendered with `String()` in the message. |
| `cause` | `unknown` | No | Underlying failure. |

**`message`:** `Spider operation '<operation>' failed`, followed by `: <details>` when `details`
is present.

## NetworkError

A network request failure: a transport error or an unsuccessful HTTP status.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class NetworkError extends Data.TaggedError('NetworkError')<{
  readonly url: string;
  readonly statusCode?: number;
  readonly method?: string;
  readonly cause?: unknown;
}>
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `url` | `string` | Yes | Request URL. |
| `statusCode` | `number` | No | HTTP status, when a response caused the failure. |
| `method` | `string` | No | HTTP method. |
| `cause` | `unknown` | No | Underlying transport failure. |

**`message`:** `Network request to <url> failed`, then `with status <statusCode>` when the
status is present, then the cause when it is present, joined by spaces.

| Static constructor | Result |
| --- | --- |
| `NetworkError.fromResponse(url: string, response: Response)` | `statusCode` from `response.status`; `method` is `'GET'`. |
| `NetworkError.fromCause(url: string, cause: unknown)` | `url` and `cause` only. |

The spider classifies a `NetworkError` by its `statusCode` into the `http_5xx`, `http_429`, and
`http_4xx` fetch-error kinds.

## TimeoutError

An operation that ran past its timeout.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class TimeoutError extends Data.TaggedError('TimeoutError')<{
  readonly url: string;
  readonly timeoutMs: number;
  readonly operation: string;
}>
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `url` | `string` | Yes | Target URL. |
| `timeoutMs` | `number` | Yes | Timeout that expired, in milliseconds. |
| `operation` | `string` | Yes | Name of the operation. |

**`message`:** `Operation '<operation>' timed out after <timeoutMs>ms for <url>`.

## RobotsTxtError

A failure to fetch `/robots.txt`. The robots service uses it internally and turns it into a
refused verdict with the reason `robots-unavailable`; no public method fails with it. See
[Robots](robots.md).

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class RobotsTxtError extends Data.TaggedError('RobotsTxtError')<{
  readonly url: string;
  readonly cause?: unknown;
  readonly message: string;
}>
```

| Static constructor | Result |
| --- | --- |
| `RobotsTxtError.fromCause(url: string, cause: unknown)` | `message` is `Failed to fetch robots.txt: <cause>`. |

`RobotsTxtError` is not a member of [`AllSpiderErrors`](#allspidererrors).

## ResponseError

A failure to read or process a response body.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class ResponseError extends Data.TaggedError('ResponseError')<{
  readonly url: string;
  readonly cause?: unknown;
  readonly message: string;
}>
```

| Static constructor | Result |
| --- | --- |
| `ResponseError.fromCause(url: string, cause: unknown)` | `message` is `Failed to read response from <url>: <cause>`. |

## ParseError

Input that does not match an expected format.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class ParseError extends Data.TaggedError('ParseError')<{
  readonly input?: string;
  readonly expected: string;
  readonly cause?: unknown;
}>
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `input` | `string` | No | The input that failed. The message shows only its first 100 characters. |
| `expected` | `string` | Yes | Name of the expected format, for example `JSON`. |
| `cause` | `unknown` | No | Underlying parser failure. |

**`message`:** `Failed to parse <expected>`, then ` from input: <first 100 characters>...` when
`input` is present.

| Static constructor | Result |
| --- | --- |
| `ParseError.json(input: string, cause?: unknown)` | `expected` is `'JSON'`. |
| `ParseError.html(input: string, cause?: unknown)` | `expected` is `'HTML'`. |

## ValidationError

A value that breaks a named constraint.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class ValidationError extends Data.TaggedError('ValidationError')<{
  readonly field: string;
  readonly value?: unknown;
  readonly constraint: string;
}>
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `field` | `string` | Yes | Name of the invalid field. |
| `value` | `unknown` | No | The rejected value. |
| `constraint` | `string` | Yes | The constraint that the value breaks. |

**`message`:** `Validation failed for field '<field>': <constraint>`.

| Static constructor | Result |
| --- | --- |
| `ValidationError.url(url: string)` | `field` is `'url'`, `constraint` is `'Invalid URL format'`. |

```ts
import { Effect } from 'effect';
import { parseUrl } from '@jambudipa/spider';

const hostname = parseUrl('not a url').pipe(
  Effect.map((url) => url.hostname),
  Effect.catchTag('ValidationError', (error) =>
    Effect.succeed(`rejected ${error.field}: ${error.constraint}`)
  )
);
```

## ConfigurationError

A configuration problem described by a free-text message. The scheduler raises it from
`getState` when no state key is configured.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class ConfigurationError extends Data.TaggedError('ConfigurationError')<{
  readonly message: string;
  readonly details?: unknown;
}>
```

## ConfigError

An invalid value for one named configuration field. `makeSpiderConfig` throws it synchronously
for invalid options; the other raisers fail their Effect with it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class ConfigError extends Data.TaggedError('ConfigError')<{
  readonly field: string;
  readonly value?: unknown;
  readonly reason: string;
}>
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `field` | `string` | Yes | Configuration field, for example `enableResumability`. |
| `value` | `unknown` | No | The rejected value. |
| `reason` | `string` | Yes | Why the value is rejected. |

**`message`:** `Configuration error for '<field>': <reason>`.

| Static constructor | Result |
| --- | --- |
| `ConfigError.invalid(field: string, value: unknown, expected: string)` | `reason` is `Expected <expected>, got <typeof value>`. |

## MiddlewareError

A failure inside a middleware phase. The `SpiderMiddleware` methods declare it as their error
type.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class MiddlewareError extends Data.TaggedError('MiddlewareError')<{
  readonly phase: 'transform' | 'error' | 'request' | 'response';
  readonly middlewareName: string;
  readonly cause?: unknown;
}>
```

**`message`:** `Middleware '<middlewareName>' failed during <phase> phase`.

| Static constructor | Result |
| --- | --- |
| `MiddlewareError.transform(middlewareName: string, cause: unknown)` | `phase` is `'transform'`. |
| `MiddlewareError.error(middlewareName: string, cause: unknown)` | `phase` is `'error'`. |

## FileSystemError

A failed file-system operation on one path. No exported API raises it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class FileSystemError extends Data.TaggedError('FileSystemError')<{
  readonly operation: 'read' | 'write' | 'create' | 'delete';
  readonly path: string;
  readonly cause?: unknown;
}>
```

**`message`:** `File system <operation> operation failed for path: <path>`.

| Static constructor | Result |
| --- | --- |
| `FileSystemError.write(path: string, cause: unknown)` | `operation` is `'write'`. |
| `FileSystemError.create(path: string, cause: unknown)` | `operation` is `'create'`. |

## PersistenceError

A failed save, load, or delete of stored state. No exported API raises this class. The
resumability backends and strategies fail with [`ResumabilityError`](resumability.md), a
separate class with the same `_tag` (`PersistenceError`). `Effect.catchTag('PersistenceError', …)`
matches both classes; `instanceof PersistenceError` matches only this one.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class PersistenceError extends Data.TaggedError('PersistenceError')<{
  readonly operation: string;
  readonly key?: string;
  readonly cause?: unknown;
  readonly message: string;
}>
```

| Static constructor | Result |
| --- | --- |
| `PersistenceError.save(cause: unknown, key?: string)` | `operation` is `'save'`; message `Failed to save state[ for key <key>]: <cause>`. |
| `PersistenceError.load(cause: unknown, key?: string)` | `operation` is `'load'`; message `Failed to load state[ for key <key>]: <cause>`. |
| `PersistenceError.delete(cause: unknown, key?: string)` | `operation` is `'delete'`; message `Failed to delete state[ for key <key>]: <cause>`. |

## ContentTypeError

A response whose content type is not in the accepted list. `ScraperService.fetchAndParse` raises
it before it parses the body.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class ContentTypeError extends Data.TaggedError('ContentTypeError')<{
  readonly url: string;
  readonly contentType: string;
  readonly expectedTypes: readonly string[];
  readonly message: string;
}>
```

| Static constructor | Result |
| --- | --- |
| `ContentTypeError.create(url: string, contentType: string, expectedTypes: readonly string[])` | Message `Invalid content type '<contentType>' for <url>. Expected one of: <expectedTypes>`. |

## RequestAbortError

A request that stopped before completion. The spider classifies it as the `timeout` fetch-error
kind.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class RequestAbortError extends Data.TaggedError('RequestAbortError')<{
  readonly url: string;
  readonly duration: number;
  readonly reason: 'timeout' | 'cancelled';
  readonly message: string;
}>
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `duration` | `number` | Yes | Elapsed time before the abort, in milliseconds. |
| `reason` | `'timeout' \| 'cancelled'` | Yes | Why the request stopped. |

| Static constructor | Result |
| --- | --- |
| `RequestAbortError.timeout(url: string, duration: number)` | `reason` is `'timeout'`; message `Request to <url> aborted after <duration>ms due to timeout`. |
| `RequestAbortError.cancelled(url: string, duration: number)` | `reason` is `'cancelled'`; message `Request to <url> cancelled after <duration>ms`. |

## AdapterNotInitialisedError

An operation on a browser adapter before its setup completed. Only internal browser code raises
it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class AdapterNotInitialisedError extends Data.TaggedError('AdapterNotInitialisedError')<{
  readonly adapterId: string;
  readonly operation: string;
  readonly message: string;
}>
```

| Static constructor | Result |
| --- | --- |
| `AdapterNotInitialisedError.create(adapterId: string, operation: string)` | Message `Adapter '<adapterId>' not initialised. Cannot perform operation: <operation>`. |

## BrowserError

A browser-level failure: launch, context, or page creation. `BrowserEngineService.launch` and
`createPage` fail with it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class BrowserError extends Data.TaggedError('BrowserError')<{
  readonly operation: string;
  readonly browserId?: string;
  readonly cause?: unknown;
}>
```

**`message`:** `Browser operation '<operation>' failed`, then ` for browser <browserId>` and
`: <cause>` when those fields are present.

| Static constructor | `operation` | `cause` |
| --- | --- | --- |
| `BrowserError.launch(cause)` | `'launch'` | The argument. |
| `BrowserError.launchFailed(cause)` | `'launch'` | The argument. |
| `BrowserError.createContext(cause)` | `'createContext'` | The argument. |
| `BrowserError.createPage(cause)` | `'createPage'` | The argument. |
| `BrowserError.closeContext(cause)` | `'closeContext'` | The argument. |
| `BrowserError.notLaunched()` | `'access'` | `'Browser not launched'` |

## BrowserCleanupError

A failure to close a browser context or a browser. Only internal browser code raises it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class BrowserCleanupError extends Data.TaggedError('BrowserCleanupError')<{
  readonly resourceType: 'context' | 'browser';
  readonly resourceId: string;
  readonly cause: unknown;
  readonly message: string;
}>
```

| Static constructor | Result |
| --- | --- |
| `BrowserCleanupError.context(id: string, cause: unknown)` | `resourceType` is `'context'`; message `Failed to close browser context '<id>': <cause>`. |
| `BrowserCleanupError.browser(id: string, cause: unknown)` | `resourceType` is `'browser'`; message `Failed to close browser '<id>': <cause>`. |

## PageError

A failed operation on one browser page. `BrowserEngineService` page methods (`navigateTo`,
`click`, `fill`, `scroll`, and others) fail with it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class PageError extends Data.TaggedError('PageError')<{
  readonly url: string;
  readonly operation: string;
  readonly selector?: string;
  readonly cause?: unknown;
}>
```

**`message`:** `Page operation '<operation>' failed for <url>`, then
` with selector '<selector>'` when `selector` is present.

## StateError

A state operation that did not complete. `SpiderService.resume` fails with it, with
`operation: 'load'`, when it cannot load the saved state.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class StateError extends Data.TaggedError('StateError')<{
  readonly operation: 'save' | 'load' | 'delete' | 'update';
  readonly stateKey?: string;
  readonly cause?: unknown;
}>
```

**`message`:** `State <operation> operation failed`, then ` for key '<stateKey>'` when
`stateKey` is present.

## SessionError

A failed operation against a session. No exported API raises this class. The session store and
the web scraping engine fail with an internal class that has the same `_tag` (`SessionError`) and
the same fields. `Effect.catchTag('SessionError', …)` matches both classes;
`instanceof SessionError` matches only this one. See [HTTP client](http-client.md) and
[Web scraping engine](web-scraping-engine.md).

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class SessionError extends Data.TaggedError('SessionError')<{
  readonly sessionId?: string;
  readonly operation: string;
  readonly cause?: unknown;
}>
```

**`message`:** `Session operation '<operation>' failed`, then ` for session <sessionId>` when
`sessionId` is present.

| Static constructor | Result |
| --- | --- |
| `SessionError.noActiveSession()` | `operation` is `'access'`, `cause` is `'No active session'`. |

## CrawlError

A crawler decision that stops work on one URL. No exported API raises it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class CrawlError extends Data.TaggedError('CrawlError')<{
  readonly url: string;
  readonly depth: number;
  readonly reason: string;
  readonly cause?: unknown;
}>
```

**`message`:** `Failed to crawl <url> at depth <depth>: <reason>`.

| Static constructor | Result |
| --- | --- |
| `CrawlError.maxDepthReached(url: string, depth: number)` | `reason` is `'Maximum depth reached'`. |
| `CrawlError.robotsBlocked(url: string)` | `depth` is `0`, `reason` is `'Blocked by robots.txt'`. |

## QueueError

A failed work-queue operation. No exported API raises it.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "{}",
    "}"
  ]
}
-->
```ts
class QueueError extends Data.TaggedError('QueueError')<{
  readonly operation: 'enqueue' | 'dequeue' | 'peek';
  readonly queueSize?: number;
  readonly cause?: unknown;
}>
```

**`message`:** `Queue <operation> operation failed`, then ` (queue size: <queueSize>)` when
`queueSize` is present.

## AllSpiderErrors

A union of the error classes in this module. It narrows on `_tag`.

<!-- snippet-check: context
{
  "before": [
    "import { AdapterNotInitialisedError, BrowserCleanupError, BrowserError, ConfigError, ConfigurationError, ContentTypeError, CrawlError, FileSystemError, MiddlewareError, NetworkError, PageError, ParseError, PersistenceError, QueueError, RequestAbortError, ResponseError, SessionError, SpiderError, StateError, TimeoutError, ValidationError } from '@jambudipa/spider'"
  ]
}
-->
```ts
type AllSpiderErrors =
  | SpiderError | NetworkError | TimeoutError | ResponseError | ParseError
  | ValidationError | ConfigurationError | ConfigError | MiddlewareError
  | FileSystemError | PersistenceError | ContentTypeError | RequestAbortError
  | AdapterNotInitialisedError | BrowserError | BrowserCleanupError | PageError
  | StateError | SessionError | CrawlError | QueueError;
```

`RobotsTxtError` is not a member. The module-specific errors in the [index](#module-specific-errors)
are not members.

```ts
import { ConfigError, ParseError, type AllSpiderErrors } from '@jambudipa/spider';

const describe = (error: AllSpiderErrors): string => {
  switch (error._tag) {
    case 'NetworkError':
      return `network ${error.statusCode ?? 'no status'}`;
    case 'ConfigError':
      return `config ${error.field}`;
    default:
      return error.message;
  }
};

describe(ConfigError.invalid('maxPages', 'ten', 'number'));
describe(ParseError.json('{oops'));
```

## isSpiderError

Narrows an unknown value to [`SpiderError`](#spidererror) with `instanceof`.

<!-- snippet-check: context
{
  "before": [
    "import { SpiderError } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const isSpiderError: (error: unknown) => error is SpiderError;
```

## isNetworkError

Narrows an unknown value to [`NetworkError`](#networkerror) or [`TimeoutError`](#timeouterror)
with `instanceof`.

<!-- snippet-check: context
{
  "before": [
    "import { NetworkError, TimeoutError } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const isNetworkError: (error: unknown) => error is NetworkError | TimeoutError;
```

## isBrowserError

Narrows an unknown value to [`BrowserError`](#browsererror) or [`PageError`](#pageerror) with
`instanceof`.

<!-- snippet-check: context
{
  "before": [
    "import { BrowserError, PageError } from '@jambudipa/spider'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const isBrowserError: (error: unknown) => error is BrowserError | PageError;
```

```ts
import { isBrowserError, isNetworkError, NetworkError, TimeoutError } from '@jambudipa/spider';

const failures: unknown[] = [
  new NetworkError({ url: 'https://example.com', statusCode: 503 }),
  new TimeoutError({ url: 'https://example.com', timeoutMs: 30_000, operation: 'fetch' }),
];

for (const failure of failures) {
  if (isNetworkError(failure)) {
    console.log(failure._tag, failure.url, failure.message);
  } else if (isBrowserError(failure)) {
    console.log(failure.operation);
  }
}
```

## Module-specific errors

These errors belong to one service and are documented with it.

| Export | Kind | Page |
| --- | --- | --- |
| `CrawlResultError`, `PageFetchError`, `PageFetchErrorKind` | type | [Spider](spider.md) |
| `HttpAdapterError` | type | [HTTP adapter](http-adapter.md) |
| `LinkExtractionError` | class | [Link extractor](link-extractor.md) |
| `NoOracleDeclaredError`, `NoControlsDrivenError`, `NothingRevealedError`, `SweepNavigatedAwayError`, `SweepNavigationFailedError` | class | [Interaction discovery](interaction-discovery.md) |
| `InteractionSweepError` | type | [Interaction discovery](interaction-discovery.md) |
| `ValidationRouteUnreachableError` | class | [Session validation](session-validation.md) |
| `CSRFTokenNotFoundError`, `APITokenNotFoundError`, `TokenNotFoundError`, `TokenExpiredError`, `StorageKeyNotFoundError` | class | [State manager](state-manager.md) |
| `LoginError`, `SessionNotValidError`, `SessionLoadError` | class | [Web scraping engine](web-scraping-engine.md) |
| `WebScrapingEngineError`, `HttpOperationError`, `HttpPostOperationError` | type | [Web scraping engine](web-scraping-engine.md) |
| `ResumabilityError` | class | [Resumability](resumability.md) |

## Related

- [Package entry point](api-reference.md)
- [Spider](spider.md) — how fetch failures reach the sink
- [How to handle robots.txt](../how-to/handle-robots-txt.md)
- [About the retry layers](../explanation/retry-layers.md)
