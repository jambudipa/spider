---
title: HTTP client
doc-type: reference
sources: [src/lib/HttpClient/CookieManager.ts, src/lib/HttpClient/EnhancedHttpClient.ts, src/lib/HttpClient/SessionStore.ts, src/lib/HttpClient/TokenExtractor.ts, src/lib/HttpClient/index.ts]
---

# HTTP client

> **TL;DR:** Four Effect services for request workflows outside the crawl loop: a cookie jar
> (`CookieManager`), a fetch client with cookies, retries and form encoding
> (`EnhancedHttpClient`), an in-memory session store (`SessionStore`), and a token extractor
> that finds CSRF and API tokens in responses (`TokenExtractor`). Each comes as a service tag,
> a `make…` constructor and a `…Live` layer. Share one `CookieManager` between the layers that
> need it.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | `CookieManager`, `CookieManagerLive`, `makeCookieManager`, `EnhancedHttpClient`, `EnhancedHttpClientLive`, `makeEnhancedHttpClient`, `SessionStore`, `SessionStoreLive`, `makeSessionStore`, `TokenExtractor`, `TokenExtractorLive`, `makeTokenExtractor` (values) |
| `@jambudipa/spider` | `CookieManagerService`, `EnhancedHttpClientService`, `HttpRequestOptions`, `HttpResponse`, `Session`, `Credentials`, `SessionStoreService`, `TokenInfo`, `TokenExtractorService` (type-only) |

| Export | Kind | Requires | Purpose |
| --- | --- | --- | --- |
| [`CookieManager`](#cookiemanager) | service tag | — | Context key for the cookie jar. |
| [`CookieManagerService`](#cookiemanagerservice) | interface | — | Cookie jar operations. |
| [`makeCookieManager`](#makecookiemanager) | function | none | Builds a cookie jar. |
| [`CookieManagerLive`](#cookiemanagerlive) | layer | none | Supplies `CookieManager`. |
| [`EnhancedHttpClient`](#enhancedhttpclient) | service tag | — | Context key for the HTTP client. |
| [`EnhancedHttpClientService`](#enhancedhttpclientservice) | interface | — | HTTP client operations. |
| [`HttpRequestOptions`](#httprequestoptions) | interface | — | Per-request options. |
| [`HttpResponse`](#httpresponse) | interface | — | A fully read response. |
| [`makeEnhancedHttpClient`](#makeenhancedhttpclient) | effect | `CookieManager` | Builds the HTTP client. |
| [`EnhancedHttpClientLive`](#enhancedhttpclientlive) | layer | `CookieManager` | Supplies `EnhancedHttpClient`. |
| [`SessionStore`](#sessionstore) | service tag | — | Context key for the session store. |
| [`SessionStoreService`](#sessionstoreservice) | interface | — | Session store operations. |
| [`Session`](#session) | interface | — | One stored session. |
| [`Credentials`](#credentials) | interface | — | Login credentials. |
| [`makeSessionStore`](#makesessionstore) | effect | `CookieManager` | Builds the session store. |
| [`SessionStoreLive`](#sessionstorelive) | layer | `CookieManager` | Supplies `SessionStore`. |
| [`TokenExtractor`](#tokenextractor) | service tag | — | Context key for the token extractor. |
| [`TokenExtractorService`](#tokenextractorservice) | interface | — | Token extractor operations. |
| [`TokenInfo`](#tokeninfo) | interface | — | One token found in a response. |
| [`makeTokenExtractor`](#maketokenextractor) | effect | `StateManager`, `EnhancedHttpClient` | Builds the token extractor. |
| [`TokenExtractorLive`](#tokenextractorlive) | layer | `StateManager`, `EnhancedHttpClient` | Supplies `TokenExtractor`. |

### Errors that these services raise

Some failures in this module use error classes that the package entry point does not export.
Match them by their `_tag`.

| `_tag` | Fields | Raised by |
| --- | --- | --- |
| `'CookieError'` | `operation: 'set' \| 'get' \| 'serialize' \| 'deserialize'`, `message: string`, `cause?: unknown` | `CookieManagerService.setCookie`, `CookieManagerService.deserialize` |
| `'JsonParseError'` | `input: string`, `cause?: unknown` | `CookieManagerService.deserialize` |
| `'JsonStringifyError'` | `input: unknown`, `cause?: unknown` | `EnhancedHttpClientService.post` |
| `'SessionError'` | `operation: string`, `sessionId?: string`, `cause?: unknown` | `SessionStoreService` methods. Same tag and fields as the exported `SessionError`, but a separate class. |
| `'TokenNotAvailableError'` | `message: string` | `TokenExtractorService.authenticatedRequest` |
| `'TokenRefreshError'` | `message: string`, `tokenType: TokenType` | `TokenExtractorService.refreshToken` |
| `'NoRefreshUrlError'` | `message: string` | `TokenExtractorService.refreshToken` |

`NetworkError`, `ParseError` and `TimeoutError` are exported; see the
[errors reference](./errors.md).

### Composing the layers

```ts
import { Layer } from 'effect';
import {
  CookieManagerLive,
  EnhancedHttpClientLive,
  SessionStoreLive,
  StateManagerLive,
  TokenExtractorLive,
} from '@jambudipa/spider';

const HttpClientLayer = TokenExtractorLive.pipe(
  Layer.provideMerge(Layer.mergeAll(EnhancedHttpClientLive, SessionStoreLive)),
  Layer.provideMerge(Layer.mergeAll(CookieManagerLive, StateManagerLive))
);
```

## CookieManager

The Effect service tag for the cookie jar. Its identifier is `'CookieManager'` and its shape is
`CookieManagerService`.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManagerService } from '@jambudipa/spider'",
    "import { Context } from 'effect'"
  ]
}
-->
```ts
class CookieManager extends Context.Service<CookieManager, CookieManagerService>()('CookieManager') {}
```

```ts
import { Effect, Option } from 'effect';
import { CookieManager, CookieManagerLive } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const jar = yield* CookieManager;
  yield* jar.setCookie('sid=abc123; Path=/', 'https://example.com/');
  const header = yield* jar.getCookieHeader('https://example.com/account');
  return Option.getOrElse(header, () => '');
}).pipe(Effect.provide(CookieManagerLive));
```

## CookieManagerService

The operations of the cookie jar. The jar is an in-memory `tough-cookie` `CookieJar`.

```ts
interface CookieManagerService {
  setCookie: (cookieString: string, url: string) => Effect.Effect<void, CookieError>;
  getCookies: (url: string) => Effect.Effect<string[]>;
  getCookieHeader: (url: string) => Effect.Effect<Option.Option<string>>;
  clearCookies: () => Effect.Effect<void>;
  serialize: () => Effect.Effect<string>;
  deserialize: (data: string) => Effect.Effect<void, CookieError | JsonParseError>;
}
```

| Method | Returns | Failures | Contract |
| --- | --- | --- | --- |
| `setCookie(cookieString, url)` | `void` | `CookieError` (`operation: 'set'`) | Stores a `Set-Cookie` string for `url`. |
| `getCookies(url)` | the cookies as strings | none | Returns `[]` when the lookup fails. |
| `getCookieHeader(url)` | `Option<string>` | none | The `Cookie` header value for `url`. `None` when no cookie matches or the lookup fails. |
| `clearCookies()` | `void` | none | Replaces the jar with an empty jar. |
| `serialize()` | a JSON string | none | The jar in `tough-cookie` serialised form. Returns `'{}'` when serialisation fails. |
| `deserialize(data)` | `void` | `JsonParseError`, `CookieError` (`operation: 'deserialize'`) | Parses `data` as a serialised jar and replaces the current jar with it. `data` must have the fields `version`, `storeType`, `rejectPublicSuffixes` and `cookies`. |

```ts
import { Effect } from 'effect';
import { makeCookieManager } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const jar = yield* makeCookieManager();
  yield* jar.setCookie('theme=dark', 'https://example.com/');
  const saved = yield* jar.serialize();
  yield* jar.clearCookies();
  yield* jar.deserialize(saved);
  return yield* jar.getCookies('https://example.com/');
});
```

## makeCookieManager

Builds one `CookieManagerService` with an empty jar.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManagerService } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeCookieManager: () => Effect.Effect<CookieManagerService>;
```

**Returns:** a new service instance. Two calls give two jars that share no cookies.

**Requirements:** none.

See the example under [`CookieManagerService`](#cookiemanagerservice).

## CookieManagerLive

A layer that supplies `CookieManager` from `makeCookieManager()`.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManager } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const CookieManagerLive: Layer.Layer<CookieManager>;
```

**Requirements:** none. `EnhancedHttpClientLive` and `SessionStoreLive` both need a
`CookieManager`. Provide one `CookieManagerLive` to both, so that they read and write the same
jar.

```ts
import { Layer } from 'effect';
import { CookieManagerLive, SessionStoreLive } from '@jambudipa/spider';

const SessionLayer = SessionStoreLive.pipe(Layer.provideMerge(CookieManagerLive));
```

## EnhancedHttpClient

The Effect service tag for the HTTP client. Its identifier is `'EnhancedHttpClient'` and its
shape is `EnhancedHttpClientService`.

<!-- snippet-check: context
{
  "before": [
    "import { EnhancedHttpClientService } from '@jambudipa/spider'",
    "import { Context } from 'effect'"
  ]
}
-->
```ts
class EnhancedHttpClient extends Context.Service<EnhancedHttpClient, EnhancedHttpClientService>()('EnhancedHttpClient') {}
```

```ts
import { Effect, Layer } from 'effect';
import { CookieManagerLive, EnhancedHttpClient, EnhancedHttpClientLive } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const http = yield* EnhancedHttpClient;
  const res = yield* http.get('https://example.com/', { timeout: 10_000 });
  return res.status;
}).pipe(Effect.provide(EnhancedHttpClientLive.pipe(Layer.provide(CookieManagerLive))));
```

## EnhancedHttpClientService

The operations of the HTTP client. Each call goes through `globalThis.fetch` and the shared
cookie jar.

```ts
interface EnhancedHttpClientService {
  readonly get: (url: string, options?: HttpRequestOptions) =>
    Effect.Effect<HttpResponse, NetworkError | ParseError | TimeoutError>;
  readonly post: (
    url: string,
    data?: string | FormData | URLSearchParams | Record<string, unknown>,
    options?: HttpRequestOptions
  ) => Effect.Effect<HttpResponse, NetworkError | ParseError | TimeoutError | JsonStringifyError>;
  readonly request: (url: string, options?: HttpRequestOptions) =>
    Effect.Effect<HttpResponse, NetworkError | ParseError | TimeoutError>;
  readonly submitForm: (url: string, formData: Record<string, string>, options?: HttpRequestOptions) =>
    Effect.Effect<HttpResponse, NetworkError | ParseError | TimeoutError>;
}
```

| Method | Contract |
| --- | --- |
| `get(url, options?)` | Sends a `GET`. Any `method` in `options` is replaced. |
| `post(url, data?, options?)` | Sends a `POST`. A string, `FormData` or `URLSearchParams` is sent as is. A plain object is serialised to JSON, and the serialisation can fail with `JsonStringifyError`. |
| `request(url, options?)` | Sends `options.method`, or `GET` when it is absent. |
| `submitForm(url, formData, options?)` | Sends a `POST` with `formData` encoded as `URLSearchParams`. Sets `Content-Type: application/x-www-form-urlencoded` unless `options.headers` sets it. |

Behaviour common to every method:

| Aspect | Behaviour |
| --- | --- |
| User-Agent | Defaults to `Mozilla/5.0 (compatible; Spider/1.0)`. A `User-Agent` in `options.headers` replaces it. |
| Cookies | Adds a `Cookie` header from the jar unless `options.headers` sets `Cookie`. Stores every `Set-Cookie` value of a successful response in the jar; a cookie that fails to store is skipped. |
| Content-Type for `POST` | When the method is `POST`, a body is present and no `Content-Type` is set: a string body that is valid JSON gets `application/json`, any other string gets `application/x-www-form-urlencoded`, `URLSearchParams` gets `application/x-www-form-urlencoded`, and `FormData` is left to `fetch`. |
| Timeout | `options.timeout`, default `30000` ms. On expiry, logs a warning with `event: 'http_request_abort'` and fails with `TimeoutError`. |
| Status | A response that is not `ok` (status outside 200–299) fails with `NetworkError` carrying `statusCode`. |
| Retries | Retries up to `options.retries` times (default `3`) with exponential backoff from `options.retryDelay` (default `1000` ms, factor 2). Retries `TimeoutError` and `NetworkError`, except a `NetworkError` with a 4xx `statusCode`. Does not retry `ParseError`. Logs each retry with `event: 'http_request_retry'`. |

**Failures:**

| Error | Condition |
| --- | --- |
| `NetworkError` | `fetch` rejected, or the response status is not 2xx. |
| `TimeoutError` | The request exceeded the timeout. |
| `ParseError` | The response body could not be read as text. |
| `JsonStringifyError` | `post` could not serialise a plain-object `data`. |

```ts
import { Effect } from 'effect';
import { EnhancedHttpClient } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const http = yield* EnhancedHttpClient;
  const json = yield* http.post('https://example.com/api/items', { name: 'widget' });
  const form = yield* http.submitForm('https://example.com/search', { q: 'spider' });
  const deleted = yield* http.request('https://example.com/items/1', { method: 'DELETE' });
  return [json.status, form.status, deleted.status];
});
```

## HttpRequestOptions

Per-request options. Omitted values use the client defaults.

```ts
interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  headers?: Record<string, string>;
  body?: string | FormData | URLSearchParams;
  timeout?: number;
  followRedirects?: boolean;
  credentials?: 'omit' | 'same-origin' | 'include';
  retries?: number;
  retryDelay?: number;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `method` | `'GET' \| 'POST' \| 'PUT' \| 'DELETE' \| 'PATCH'` | No | `'GET'` | The HTTP verb. `get`, `post` and `submitForm` set it themselves. |
| `headers` | `Record<string, string>` | No | — | Headers merged over the default `User-Agent`. |
| `body` | `string \| FormData \| URLSearchParams` | No | — | The request payload. `post` and `submitForm` set it themselves. |
| `timeout` | `number` | No | `30000` | Maximum request duration in milliseconds. |
| `followRedirects` | `boolean` | No | follow | `false` sends `redirect: 'manual'`; any other value sends `redirect: 'follow'`. |
| `credentials` | `'omit' \| 'same-origin' \| 'include'` | No | `'same-origin'` | The Fetch credentials policy. |
| `retries` | `number` | No | `3` | Retries after the first failed attempt. |
| `retryDelay` | `number` | No | `1000` | First backoff delay in milliseconds; each later delay doubles. |

```ts
import type { HttpRequestOptions } from '@jambudipa/spider';

const options: HttpRequestOptions = {
  headers: { Accept: 'text/html' },
  timeout: 10_000,
  retries: 2,
  retryDelay: 500,
};
```

## HttpResponse

A fully read response from `EnhancedHttpClientService`.

```ts
interface HttpResponse {
  url: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  cookies?: string[];
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `url` | `string` | The final URL after `fetch` follows redirects. |
| `status` | `number` | The HTTP status code. Always 2xx, because other statuses fail. |
| `statusText` | `string` | The HTTP status text. |
| `headers` | `Record<string, string>` | Response headers copied into a plain object. |
| `body` | `string` | The decoded response body. |
| `cookies` | `string[]` | The `Set-Cookie` values of the response. Absent when there were none. |

## makeEnhancedHttpClient

An `Effect` that builds an `EnhancedHttpClientService` over the `CookieManager` in context.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManager, EnhancedHttpClientService } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeEnhancedHttpClient: Effect.Effect<EnhancedHttpClientService, never, CookieManager>;
```

**Requirements:** `CookieManager`.

```ts
import { Effect } from 'effect';
import { CookieManagerLive, makeEnhancedHttpClient } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const http = yield* makeEnhancedHttpClient;
  return yield* http.get('https://example.com/');
}).pipe(Effect.provide(CookieManagerLive));
```

## EnhancedHttpClientLive

A layer that supplies `EnhancedHttpClient` from `makeEnhancedHttpClient`.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManager, EnhancedHttpClient } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const EnhancedHttpClientLive: Layer.Layer<EnhancedHttpClient, never, CookieManager>;
```

**Requirements:** `CookieManager`. See the example under
[`EnhancedHttpClient`](#enhancedhttpclient).

## SessionStore

The Effect service tag for the session store. Its identifier is `'SessionStore'` and its shape
is `SessionStoreService`.

<!-- snippet-check: context
{
  "before": [
    "import { SessionStoreService } from '@jambudipa/spider'",
    "import { Context } from 'effect'"
  ]
}
-->
```ts
class SessionStore extends Context.Service<SessionStore, SessionStoreService>()('SessionStore') {}
```

```ts
import { Effect, Layer } from 'effect';
import { CookieManagerLive, SessionStore, SessionStoreLive } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const store = yield* SessionStore;
  const session = yield* store.createSession('crawl-1');
  yield* store.updateSessionData({ account: 'reader' });
  const exported = yield* store.exportSession();
  yield* store.clearSession();
  yield* store.importSession(exported);
  return { id: session.id, valid: yield* store.isSessionValid() };
}).pipe(Effect.provide(SessionStoreLive.pipe(Layer.provideMerge(CookieManagerLive))));
```

## SessionStoreService

The operations of the session store. One instance holds a map of sessions in memory and
tracks one current session. Sessions do not persist beyond the instance unless you export them.

<!-- snippet-check: context
{
  "before": [
    "import { Session, SessionError } from '@jambudipa/spider'",
    "import { Effect, Option } from 'effect'"
  ]
}
-->
```ts
interface SessionStoreService {
  createSession: (id?: string) => Effect.Effect<Session>;
  getCurrentSession: () => Effect.Effect<Option.Option<Session>>;
  loadSession: (id: string) => Effect.Effect<void, SessionError>;
  saveSession: () => Effect.Effect<string, SessionError>;
  clearSession: () => Effect.Effect<void>;
  isSessionValid: () => Effect.Effect<boolean>;
  updateSessionData: (data: Record<string, unknown>) => Effect.Effect<void, SessionError>;
  exportSession: () => Effect.Effect<string, SessionError>;
  importSession: (data: string) => Effect.Effect<void, SessionError>;
}
```

| Method | Returns | Failures | Contract |
| --- | --- | --- | --- |
| `createSession(id?)` | the new `Session` | none | Stores a session with the current serialised cookie jar, empty tokens, no user data and an expiry 24 hours from now. Makes it the current session. Without `id`, the id is `session_<epoch milliseconds>_<six base-36 characters>`. |
| `getCurrentSession()` | `Option<Session>` | none | The current session with `lastUsedAt` set to now. `None` when no session is current. |
| `loadSession(id)` | `void` | `SessionError` (`operation: 'load'`) | Fails when `id` is not stored or its expiry has passed. Otherwise loads its cookies into the jar, makes it current and updates `lastUsedAt`. |
| `saveSession()` | the session id | `SessionError` (`operation: 'access'`) | Writes the current serialised jar into the current session and returns its id. When no session is current, creates one as `createSession` does and returns its id. |
| `clearSession()` | `void` | none | Removes the current session from the store, unsets it and clears the cookie jar. |
| `isSessionValid()` | `boolean` | none | `true` when a session is current, is stored, and has not expired. |
| `updateSessionData(data)` | `void` | `SessionError` (`operation: 'access'` or `'load'`) | Merges `data` shallowly into the current session's `userData` and updates `lastUsedAt`. Fails when no session is current. |
| `exportSession()` | a JSON string | `SessionError` (`operation: 'export'`, `'load'` or `'import'`) | Serialises the current session. Dates become ISO 8601 strings and tokens become `[type, value]` pairs. The `cookies` field is the snapshot from the last `createSession` or `saveSession`, not the live jar. |
| `importSession(data)` | `void` | `SessionError` (`operation: 'import'`) | Decodes a string from `exportSession`, drops tokens whose type is not a `TokenType`, stores the session, loads its cookies into the jar and makes it current. Fails on invalid JSON, an invalid shape or an invalid date. |

## Session

One stored session.

<!-- snippet-check: context
{
  "before": [
    "import { TokenType } from '@jambudipa/spider'",
    "import { DateTime, HashMap, Option } from 'effect'"
  ]
}
-->
```ts
interface Session {
  id: string;
  cookies: string;
  tokens: HashMap.HashMap<TokenType, string>;
  userData: Option.Option<Record<string, unknown>>;
  createdAt: DateTime.Utc;
  lastUsedAt: DateTime.Utc;
  expiresAt: Option.Option<DateTime.Utc>;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `id` | `string` | The store key. |
| `cookies` | `string` | The serialised cookie jar at the last `createSession` or `saveSession`. |
| `tokens` | `HashMap<TokenType, string>` | Tokens by purpose. `SessionStoreService` creates sessions with an empty map; an import restores the map from the exported data. |
| `userData` | `Option<Record<string, unknown>>` | Caller-owned metadata from `updateSessionData`. |
| `createdAt` | `DateTime.Utc` | When the session entered the store. |
| `lastUsedAt` | `DateTime.Utc` | The most recent read or write through the store. |
| `expiresAt` | `Option<DateTime.Utc>` | The expiry. `createSession` sets 24 hours after creation. |

## Credentials

Credentials for an authentication workflow. No operation in this module takes this type; the
[web scraping engine](./web-scraping-engine.md) uses its own `LoginCredentials`.

```ts
interface Credentials {
  username: string;
  password: string;
  additionalFields: Record<string, unknown>;
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `username` | `string` | Yes | The account identifier. |
| `password` | `string` | Yes | The account secret. |
| `additionalFields` | `Record<string, unknown>` | Yes | Target-specific extra fields. |

```ts
import type { Credentials } from '@jambudipa/spider';

const credentials: Credentials = {
  username: 'reader',
  password: 'secret',
  additionalFields: { tenant: 'acme' },
};
```

## makeSessionStore

An `Effect` that builds a `SessionStoreService` over the `CookieManager` in context, with an
empty session map.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManager, SessionStoreService } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeSessionStore: Effect.Effect<SessionStoreService, never, CookieManager>;
```

**Requirements:** `CookieManager`.

## SessionStoreLive

A layer that supplies `SessionStore` from `makeSessionStore`.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManager, SessionStore } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const SessionStoreLive: Layer.Layer<SessionStore, never, CookieManager>;
```

**Requirements:** `CookieManager`. Each build of the layer holds its own sessions. See the
example under [`SessionStore`](#sessionstore).

## TokenExtractor

The Effect service tag for the token extractor. Its identifier is `'TokenExtractor'` and its
shape is `TokenExtractorService`.

<!-- snippet-check: context
{
  "before": [
    "import { TokenExtractorService } from '@jambudipa/spider'",
    "import { Context } from 'effect'"
  ]
}
-->
```ts
class TokenExtractor extends Context.Service<TokenExtractor, TokenExtractorService>()('TokenExtractor') {}
```

```ts
import { Effect, Layer } from 'effect';
import {
  CookieManagerLive,
  EnhancedHttpClient,
  EnhancedHttpClientLive,
  StateManagerLive,
  TokenExtractor,
  TokenExtractorLive,
} from '@jambudipa/spider';

const TokenLayer = TokenExtractorLive.pipe(
  Layer.provideMerge(EnhancedHttpClientLive),
  Layer.provideMerge(Layer.mergeAll(CookieManagerLive, StateManagerLive))
);

const program = Effect.gen(function* () {
  const http = yield* EnhancedHttpClient;
  const extractor = yield* TokenExtractor;
  const page = yield* http.get('https://example.com/form');
  const found = yield* extractor.extractTokensFromResponse(page);
  return found.map((t) => `${t.type} from ${t.source}`);
}).pipe(Effect.provide(TokenLayer));
```

## TokenExtractorService

The operations of the token extractor. Every token that it finds is stored in the
[state manager](./state-manager.md) with an expiry one hour from now, which replaces the earlier
token of the same type.

```ts
interface TokenExtractorService {
  extractTokensFromResponse: (response: HttpResponse) => Effect.Effect<TokenInfo[]>;
  extractCSRFFromResponse: (response: HttpResponse) => Effect.Effect<Option.Option<string>>;
  extractAPIFromResponse: (response: HttpResponse) => Effect.Effect<Option.Option<string>>;
  authenticatedRequest: (
    url: string,
    options?: { requireCSRF?: boolean; requireAPI?: boolean; customHeaders?: Record<string, string> }
  ) => Effect.Effect<HttpResponse, TokenExtractorError>;
  detectTokenRotation: (oldToken: string, response: HttpResponse, type: TokenType) => Effect.Effect<boolean>;
  refreshToken: (type: TokenType, refreshUrl?: string) => Effect.Effect<string, TokenExtractorError>;
}
```

`TokenExtractorError` is `NetworkError | ParseError | TimeoutError | Error |
TokenNotAvailableError | TokenRefreshError | NoRefreshUrlError`. The entry point does not
export this alias.

Token sources:

| `source` | Where the extractor looks | Types found |
| --- | --- | --- |
| `'html'` | `content` of `meta[name="csrf-token"]`, `meta[name="_csrf"]`, `meta[name="csrf_token"]`, `meta[name="authenticity_token"]`; `value` of `input[name="csrf_token"]`, `input[name="_csrf"]`, `input[name="authenticity_token"]`, `input[name="__RequestVerificationToken"]` | `CSRF` |
| `'html'` | `content` of `meta[name="api-key"]`, `meta[name="api_key"]`, `meta[name="api-token"]`, `meta[name="access-token"]` | `API` |
| `'script'` | Inline scripts: assignments to `window.csrfToken`, `csrf_token`, `_token`, `authenticity_token`, `X-CSRF-Token` | `CSRF` |
| `'script'` | Inline scripts: assignments to `api_key`, `api_token`, `X-Secret-Token`, `authorization: "Bearer …"`, `access_token`, `secret_key` | `API` |
| `'script'` | Inline scripts: `window['…token…'] = '…'`. A key that contains `csrf` or `authenticity` gives `CSRF`; any other key gives `API`. | `CSRF`, `API` |
| `'header'` | `x-csrf-token` | `CSRF` |
| `'header'` | `x-auth-token`, `authorization`, `x-access-token` | `AUTH` |
| `'header'` | `x-api-key` | `API` |

The `'json'` source exists in the `TokenInfo` type, but no operation produces it.

| Method | Returns | Failures | Contract |
| --- | --- | --- | --- |
| `extractTokensFromResponse(response)` | `TokenInfo[]` | none | Searches the body (HTML and scripts) and the headers. Removes duplicates with the same type and value, stores each token, and logs it at debug level with `event: 'token_found'`. |
| `extractCSRFFromResponse(response)` | `Option<string>` | none | Searches the body (HTML and scripts) for the first CSRF token and stores it. |
| `extractAPIFromResponse(response)` | `Option<string>` | none | Searches the scripts and headers for the first API token and stores it. |
| `authenticatedRequest(url, options?)` | `HttpResponse` | `TokenNotAvailableError`, HTTP errors | Sends a `GET` through `EnhancedHttpClient` with `customHeaders` and the headers below. Then runs `detectTokenRotation` for each required type. |
| `detectTokenRotation(oldToken, response, type)` | `boolean` | none | Searches the body and headers for a token of `type` whose value differs from `oldToken`. When one exists, stores it, logs `event: 'token_rotated'` at debug level, and returns `true`. |
| `refreshToken(type, refreshUrl?)` | the new token | `NoRefreshUrlError`, `TokenRefreshError`, HTTP errors | Fails with `NoRefreshUrlError` without `refreshUrl`. Otherwise sends a `GET` to it, stores the first token of `type` and returns it. Fails with `TokenRefreshError` when the response holds no token of `type`. |

`authenticatedRequest` options:

| Option | Type | Default | Contract |
| --- | --- | --- | --- |
| `requireCSRF` | `boolean` | `false` | When no valid CSRF token is stored, fetches the origin of `url` and extracts one from its HTML. When a token is then available, adds `X-CSRF-Token` and `X-Requested-With: XMLHttpRequest`. A missing CSRF token does not fail the request. |
| `requireAPI` | `boolean` | `false` | Fails with `TokenNotAvailableError` when no valid API token is stored. Otherwise adds `Authorization: Bearer <token>` and `X-API-Key: <token>`. |
| `customHeaders` | `Record<string, string>` | `{}` | Extra request headers. Token headers replace headers of the same name. |

```ts
import { Effect } from 'effect';
import { TokenExtractor, TokenType } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const extractor = yield* TokenExtractor;
  const res = yield* extractor.authenticatedRequest('https://example.com/api/me', {
    requireCSRF: true,
  });
  const fresh = yield* extractor.refreshToken(TokenType.API, 'https://example.com/token');
  return { status: res.status, fresh };
});
```

## TokenInfo

One token found in a response.

<!-- snippet-check: context
{
  "before": [
    "import { TokenType } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface TokenInfo {
  type: TokenType;
  value: string;
  source: 'html' | 'header' | 'script' | 'json';
  selector?: string;
  pattern?: string;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `type` | `TokenType` | The token purpose. |
| `value` | `string` | The secret token value. |
| `source` | `'html' \| 'header' \| 'script' \| 'json'` | Where the extractor found the value. |
| `selector` | `string` | The CSS selector, for an `'html'` result. |
| `pattern` | `string` | The pattern name (for a `'script'` result) or the header name (for a `'header'` result). |

## makeTokenExtractor

An `Effect` that builds a `TokenExtractorService` over the `StateManager` and
`EnhancedHttpClient` in context.

<!-- snippet-check: context
{
  "before": [
    "import { EnhancedHttpClient, StateManager, TokenExtractorService } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeTokenExtractor: Effect.Effect<TokenExtractorService, never, StateManager | EnhancedHttpClient>;
```

**Requirements:** `StateManager`, `EnhancedHttpClient`.

## TokenExtractorLive

A layer that supplies `TokenExtractor` from `makeTokenExtractor`.

<!-- snippet-check: context
{
  "before": [
    "import { EnhancedHttpClient, StateManager, TokenExtractor } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const TokenExtractorLive: Layer.Layer<TokenExtractor, never, StateManager | EnhancedHttpClient>;
```

**Requirements:** `StateManager`, `EnhancedHttpClient`. See the example under
[`TokenExtractor`](#tokenextractor).

## Related pages

- [State manager reference](./state-manager.md)
- [Web scraping engine reference](./web-scraping-engine.md) — combines these services into one login workflow
- [HTTP adapter reference](./http-adapter.md) — the crawl-loop fetcher, separate from this client
- [Errors reference](./errors.md)
- [How to handle authentication](../how-to/authentication.md)
