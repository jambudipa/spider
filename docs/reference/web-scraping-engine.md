---
title: Web scraping engine
doc-type: reference
sources: [src/lib/WebScrapingEngine/WebScrapingEngine.service.ts, src/lib/WebScrapingEngine/index.ts]
---

# Web scraping engine

> **TL;DR:** `WebScrapingEngine` is an Effect service that combines the HTTP client, cookie jar,
> session store, token extractor and state manager into one authenticated workflow. It submits
> a login form with its CSRF token, fetches pages behind the session, submits CSRF-protected
> forms, makes API requests with a stored token, and exports or imports sessions. Provide
> `WebScrapingEngineLive` together with its five dependency layers.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | `WebScrapingEngine`, `WebScrapingEngineLive`, `makeWebScrapingEngine`, `LoginError`, `SessionNotValidError`, `SessionLoadError` (values) |
| `@jambudipa/spider` | `WebScrapingEngineService`, `LoginCredentials`, `ScrapingSession`, `WebScrapingEngineError`, `HttpOperationError`, `HttpPostOperationError` (type-only) |

| Export | Kind | Purpose |
| --- | --- | --- |
| [`WebScrapingEngine`](#webscrapingengine) | service tag | The Effect context key for the engine. |
| [`WebScrapingEngineService`](#webscrapingengineservice) | interface | The engine operations. |
| [`makeWebScrapingEngine`](#makewebscrapingengine) | effect | Builds the engine from its dependencies. |
| [`WebScrapingEngineLive`](#webscrapingenginelive) | layer | Supplies `WebScrapingEngine`. |
| [`LoginCredentials`](#logincredentials) | interface | The login form input. |
| [`ScrapingSession`](#scrapingsession) | interface | The session state that the engine returns. |
| [`LoginError`](#loginerror) | error | The login response did not count as authenticated. |
| [`SessionNotValidError`](#sessionnotvaliderror) | error | No valid session for an authenticated fetch. |
| [`SessionLoadError`](#sessionloaderror) | error | A load did not yield a current session. |
| [`WebScrapingEngineError`](#webscrapingengineerror) | type | Union of the three engine errors. |
| [`HttpOperationError`](#httpoperationerror) | type | Union of the HTTP errors. |
| [`HttpPostOperationError`](#httppostoperationerror) | type | `HttpOperationError` plus the JSON serialisation error. |

## WebScrapingEngine

The Effect service tag. Its identifier is `'WebScrapingEngine'` and its shape is
`WebScrapingEngineService`.

<!-- snippet-check: context
{
  "before": [
    "import { WebScrapingEngineService } from '@jambudipa/spider'",
    "import { Context } from 'effect'"
  ]
}
-->
```ts
class WebScrapingEngine extends Context.Service<WebScrapingEngine, WebScrapingEngineService>()('WebScrapingEngine') {}
```

```ts
import { Effect, Layer } from 'effect';
import {
  CookieManagerLive,
  EnhancedHttpClientLive,
  SessionStoreLive,
  StateManagerLive,
  TokenExtractorLive,
  WebScrapingEngine,
  WebScrapingEngineLive,
} from '@jambudipa/spider';

const EngineLayer = WebScrapingEngineLive.pipe(
  Layer.provideMerge(TokenExtractorLive),
  Layer.provideMerge(Layer.mergeAll(EnhancedHttpClientLive, SessionStoreLive)),
  Layer.provideMerge(Layer.mergeAll(CookieManagerLive, StateManagerLive))
);

const program = Effect.gen(function* () {
  const engine = yield* WebScrapingEngine;
  const session = yield* engine.login({
    username: 'reader',
    password: 'secret',
    loginUrl: 'https://example.com/login',
  });
  const page = yield* engine.fetchAuthenticated('https://example.com/account');
  return { sessionId: session.id, status: page.status };
}).pipe(Effect.provide(EngineLayer));
```

## WebScrapingEngineService

The operations of the engine.

<!-- snippet-check: context
{
  "before": [
    "import { HttpOperationError, HttpPostOperationError, HttpResponse, LoginCredentials, LoginError, ScrapingSession, SessionError, SessionLoadError, SessionNotValidError } from '@jambudipa/spider'",
    "import { Effect } from 'effect'"
  ]
}
-->
```ts
interface WebScrapingEngineService {
  login: (credentials: LoginCredentials) =>
    Effect.Effect<ScrapingSession, HttpOperationError | SessionError | LoginError>;
  fetchAuthenticated: (url: string) =>
    Effect.Effect<HttpResponse, HttpOperationError | SessionNotValidError>;
  submitFormWithCSRF: (url: string, formData: Record<string, string>, csrfUrl?: string) =>
    Effect.Effect<HttpResponse, HttpOperationError>;
  makeAPIRequest: (url: string, method?: 'GET' | 'POST' | 'PUT' | 'DELETE', data?: Record<string, unknown>) =>
    Effect.Effect<HttpResponse, HttpPostOperationError>;
  createSession: (id?: string) => Effect.Effect<ScrapingSession>;
  loadSession: (id: string) => Effect.Effect<ScrapingSession, SessionError | SessionLoadError>;
  exportSession: () => Effect.Effect<string, SessionError>;
  importSession: (data: string) => Effect.Effect<void, SessionError>;
  clearAll: () => Effect.Effect<void>;
}
```

`HttpResponse` is the response type of the [HTTP client](./http-client.md#httpresponse).
`SessionError` here is the session store error with `_tag: 'SessionError'`; see the
[HTTP client errors](./http-client.md#errors-that-these-services-raise).

### login

Submits a login form and creates a session.

| Step | Behaviour |
| --- | --- |
| 1 | Sends a `GET` to `loginUrl` and extracts a CSRF token from the response. |
| 2 | Builds the form: `usernameField` (default `'username'`) set to `username`, `passwordField` (default `'password'`) set to `password`, then `additionalFields`. |
| 3 | When a CSRF token exists, adds it under the first of `csrf_token`, `_csrf`, `authenticity_token`, `__RequestVerificationToken` that appears as `name="…"` in the login page. The default field is `csrf_token`. |
| 4 | Posts the form to `loginUrl` as `application/x-www-form-urlencoded`. |
| 5 | Treats the response as authenticated when its status is 200 or 302, or when it has a `location` header. Otherwise fails with `LoginError`. |
| 6 | Extracts tokens from the response, creates a session in the session store, and records `authenticated: true`, `username` and `loginTime` (ISO 8601) in its user data. |

**Returns:** a `ScrapingSession` with `authenticated: true` and the stored `CSRF`, `API` and
`AUTH` tokens.

**Failures:** `LoginError`; `NetworkError`, `ParseError` or `TimeoutError` from the HTTP client;
`SessionError` from the session store.

The engine logs `event: 'login_start'` and `event: 'csrf_token_added'` at debug level, and
`event: 'login_success'` at info level.

### fetchAuthenticated

Sends a `GET` to `url` with the cookies in the jar.

**Failures:** `SessionNotValidError` when the session store has no current, unexpired session;
the HTTP errors otherwise.

### submitFormWithCSRF

Posts a form with a CSRF token added.

| Condition | Token source |
| --- | --- |
| A valid CSRF token is stored. | The stored token. |
| No valid token is stored and `csrfUrl` is set. | A `GET` to `csrfUrl`, then extraction from its response. |
| No token found yet and `csrfUrl` is not set. | A `GET` to `url`, then extraction from its response. |

When a token exists, the engine adds it to the form under `csrf_token`, logs
`event: 'csrf_protected_form'` at debug level, posts the form to `url`, and then checks the
response for a rotated CSRF token. Without a token, it posts the form unchanged.

**Failures:** `NetworkError`, `ParseError` or `TimeoutError`.

### makeAPIRequest

Makes an API request with the stored API token, with a fallback when that fails.

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `url` | `string` | Yes | — | The API endpoint. |
| `method` | `'GET' \| 'POST' \| 'PUT' \| 'DELETE'` | No | `'GET'` | Selects the fallback request. |
| `data` | `Record<string, unknown>` | No | — | The JSON body of the fallback request when `method` is not `'GET'`. |

The engine first calls `TokenExtractor.authenticatedRequest` with `requireAPI: true` and the
headers `Content-Type: application/json` and `Accept: application/json`. That request is a
`GET` without a body for every `method`. When it fails for any reason, including a missing API
token, the engine sends a fallback: a `GET` when `method` is `'GET'`, otherwise a `POST` of
`data`.

**Failures:** the errors of the fallback request: `NetworkError`, `ParseError`, `TimeoutError`
or `JsonStringifyError`.

### createSession

Creates a session in the session store with an optional `id`.

**Returns:** a `ScrapingSession` with `authenticated: false`, the stored `CSRF`, `API` and
`AUTH` tokens, and `startTime` set to the creation time.

### loadSession

Loads session `id` from the session store and makes it current.

**Returns:** a `ScrapingSession`. `authenticated` is `true` only when the session's user data has
`authenticated === true`. `tokens` holds the stored `CSRF`, `API` and `AUTH` tokens.

**Failures:** `SessionError` when the id is not stored or the session has expired;
`SessionLoadError` when no current session exists after the load.

### exportSession

Returns `SessionStore.exportSession()`: the current session as a JSON string.

**Failures:** `SessionError` when no session is current.

### importSession

Calls `SessionStore.importSession(data)`: stores the session from the JSON string, loads its
cookies and makes it current.

**Failures:** `SessionError` when `data` is not a valid exported session.

### clearAll

Clears the current session, the cookie jar, and all tokens and simulated storage in the state
manager.

```ts
import { Effect } from 'effect';
import { WebScrapingEngine } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const engine = yield* WebScrapingEngine;
  yield* engine.submitFormWithCSRF('https://example.com/profile', { bio: 'hi' });
  yield* engine.makeAPIRequest('https://example.com/api/items', 'POST', { name: 'x' });
  const exported = yield* engine.exportSession();
  yield* engine.clearAll();
  yield* engine.importSession(exported);
});
```

## makeWebScrapingEngine

An `Effect` that builds a `WebScrapingEngineService` from the services in context.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManager, EnhancedHttpClient, SessionStore, StateManager, TokenExtractor, WebScrapingEngineService } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeWebScrapingEngine: Effect.Effect<
  WebScrapingEngineService,
  never,
  EnhancedHttpClient | CookieManager | SessionStore | TokenExtractor | StateManager
>;
```

**Requirements:** `EnhancedHttpClient`, `CookieManager`, `SessionStore`, `TokenExtractor`,
`StateManager`. The engine works on the instances in context, so give `EnhancedHttpClient` and
`SessionStore` the same `CookieManager`, and give `TokenExtractor` the same `StateManager`.

## WebScrapingEngineLive

A layer that supplies `WebScrapingEngine` from `makeWebScrapingEngine`.

<!-- snippet-check: context
{
  "before": [
    "import { CookieManager, EnhancedHttpClient, SessionStore, StateManager, TokenExtractor, WebScrapingEngine } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const WebScrapingEngineLive: Layer.Layer<
  WebScrapingEngine,
  never,
  EnhancedHttpClient | CookieManager | SessionStore | TokenExtractor | StateManager
>;
```

**Requirements:** the same five services as `makeWebScrapingEngine`. See the layer composition
under [`WebScrapingEngine`](#webscrapingengine).

## LoginCredentials

The input of `login`.

```ts
interface LoginCredentials {
  username: string;
  password: string;
  loginUrl: string;
  usernameField?: string;
  passwordField?: string;
  additionalFields?: Record<string, string>;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `username` | `string` | Yes | — | The account name. |
| `password` | `string` | Yes | — | The account secret. |
| `loginUrl` | `string` | Yes | — | The page that serves and accepts the login form. |
| `usernameField` | `string` | No | `'username'` | The form field name for `username`. |
| `passwordField` | `string` | No | `'password'` | The form field name for `password`. |
| `additionalFields` | `Record<string, string>` | No | — | Extra form fields, such as a tenant or locale. They can replace the username and password fields. |

```ts
import type { LoginCredentials } from '@jambudipa/spider';

const credentials: LoginCredentials = {
  username: 'reader',
  password: 'secret',
  loginUrl: 'https://example.com/login',
  usernameField: 'email',
  additionalFields: { remember: '1' },
};
```

## ScrapingSession

The session state that `login`, `createSession` and `loadSession` return. It is a snapshot; it
does not change when the stored tokens change later.

<!-- snippet-check: context
{
  "before": [
    "import { TokenType } from '@jambudipa/spider'",
    "import { DateTime, HashMap } from 'effect'"
  ]
}
-->
```ts
interface ScrapingSession {
  id: string;
  authenticated: boolean;
  tokens: HashMap.HashMap<TokenType, string>;
  startTime: DateTime.Utc;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `id` | `string` | The session id in the session store. |
| `authenticated` | `boolean` | `true` after a successful `login`, or for a loaded session whose user data has `authenticated === true`. |
| `tokens` | `HashMap<TokenType, string>` | The stored `CSRF`, `API` and `AUTH` tokens that were valid when the snapshot was taken. |
| `startTime` | `DateTime.Utc` | The session start time. |

## LoginError

Tagged error `'LoginError'`. `login` fails with it when the form response has a status other than
200 or 302 and no `location` header.

| Field | Type | Contract |
| --- | --- | --- |
| `status` | `number` | The response status. |
| `message` | `string` | `` `Login failed with status ${status}` ``. |

## SessionNotValidError

Tagged error `'SessionNotValidError'`. `fetchAuthenticated` fails with it when no current,
unexpired session exists.

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | `'No valid session. Please login first.'` |

## SessionLoadError

Tagged error `'SessionLoadError'`. `loadSession` fails with it when the session store has no
current session after the load.

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | `'Failed to load session'` |

```ts
import { Effect } from 'effect';
import { WebScrapingEngine } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const engine = yield* WebScrapingEngine;
  const session = yield* engine.login({
    username: 'reader',
    password: 'secret',
    loginUrl: 'https://example.com/login',
  });
  return yield* engine.loadSession(session.id);
}).pipe(
  Effect.catchTags({
    LoginError: (e) => Effect.succeed(`login failed: ${e.status}`),
    SessionLoadError: (e) => Effect.succeed(e.message),
  })
);
```

## WebScrapingEngineError

The union of the engine's own errors.

<!-- snippet-check: context
{
  "before": [
    "import { LoginError, SessionLoadError, SessionNotValidError } from '@jambudipa/spider'"
  ]
}
-->
```ts
type WebScrapingEngineError = LoginError | SessionNotValidError | SessionLoadError;
```

```ts
import type { WebScrapingEngineError } from '@jambudipa/spider';

const describe = (e: WebScrapingEngineError): string => {
  switch (e._tag) {
    case 'LoginError':
      return `status ${e.status}`;
    case 'SessionNotValidError':
    case 'SessionLoadError':
      return e.message;
  }
};
```

## HttpOperationError

The union of the errors that an HTTP client request can raise.

<!-- snippet-check: context
{
  "before": [
    "import { NetworkError, ParseError, TimeoutError } from '@jambudipa/spider'"
  ]
}
-->
```ts
type HttpOperationError = NetworkError | ParseError | TimeoutError;
```

See the [errors reference](./errors.md) for each class.

## HttpPostOperationError

`HttpOperationError` plus `JsonStringifyError` (tag `'JsonStringifyError'`), which a `POST`
raises when it cannot serialise its data. The entry point does not export the
`JsonStringifyError` class.

```ts
type HttpPostOperationError = HttpOperationError | JsonStringifyError;
```

## Related pages

- [HTTP client reference](./http-client.md) — the services that the engine combines
- [State manager reference](./state-manager.md)
- [How to handle authentication](../how-to/authentication.md)
- [How to validate a session](../how-to/validate-a-session.md)
- [Errors reference](./errors.md)
