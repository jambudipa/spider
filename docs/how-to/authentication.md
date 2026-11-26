---
title: How to crawl pages behind a login
doc-type: how-to
sources:
  - src/lib/HttpClient/
  - src/lib/StateManager/
  - src/lib/WebScrapingEngine/
  - src/lib/HttpAdapter/
  - src/lib/Robots/Robots.service.ts
---

# How to crawl pages behind a login

> **TL;DR:** Log in with `WebScrapingEngine` (or `EnhancedHttpClient`), which keeps the session
> cookies in a shared `CookieManager` jar. `spider.crawl` does not read that jar, so pass the
> cookies to the crawl through an `httpAdapter` that adds a `Cookie` header to every page fetch.
> Prove the session works before a long crawl.

## When you need this

Use this guide when the pages you want are only served to a signed-in user, and the site signs
you in with a form, a session cookie, or a bearer token.

## Prerequisites

- A working crawl with `SpiderService`. See the
  [getting-started tutorial](../tutorials/getting-started.md).
- An account on the site. Read the credentials from the environment, not from source code.
- The login form's URL and field names. Inspect the form in a browser to find them.

## Steps

### 1. Build the authentication layer

`WebScrapingEngine` needs `EnhancedHttpClient`, `CookieManager`, `SessionStore`,
`TokenExtractor`, and `StateManager`. Build them so that they share one cookie jar. Save this
as `auth-layer.ts`:

```typescript
import { Layer } from 'effect';
import {
  CookieManagerLive,
  EnhancedHttpClientLive,
  SessionStoreLive,
  StateManagerLive,
  TokenExtractorLive,
  WebScrapingEngineLive,
} from '@jambudipa/spider';

// WebScrapingEngine, EnhancedHttpClient, and CookieManager share one cookie jar.
export const AuthLayer = WebScrapingEngineLive.pipe(
  Layer.provideMerge(Layer.mergeAll(SessionStoreLive, TokenExtractorLive)),
  Layer.provideMerge(EnhancedHttpClientLive),
  Layer.provideMerge(Layer.mergeAll(CookieManagerLive, StateManagerLive))
);
```

`Layer.provideMerge` keeps `CookieManager` and `EnhancedHttpClient` in the output, so the
program can use them as well as the engine.

### 2. Write an adapter that sends the cookies

The spider fetches pages through its `httpAdapter`. This adapter reads the `Cookie` header for
each URL from the jar and then calls the built-in `defaultUndiciAdapter`. Save it as
`with-cookies.ts`:

```typescript
import { Effect, Option } from 'effect';
import {
  type CookieManagerService,
  type HttpAdapter,
  defaultUndiciAdapter,
} from '@jambudipa/spider';

// Sends the jar's cookies for each URL with every page fetch.
export const withCookies = (cookies: CookieManagerService): HttpAdapter => ({
  fetch: (request) =>
    cookies.getCookieHeader(request.url).pipe(
      Effect.flatMap((cookieHeader) =>
        defaultUndiciAdapter.fetch(
          Option.match(cookieHeader, {
            onNone: () => request,
            onSome: (value) => ({
              ...request,
              headers: { ...request.headers, Cookie: value },
            }),
          })
        )
      )
    ),
});
```

The adapter does not store `Set-Cookie` headers from crawled pages back into the jar. The
`robots.txt` fetch does not use the adapter and never sends credentials.

### 3. Log in, then crawl

```typescript
import { Effect, Layer, Sink } from 'effect';
import {
  CookieManager,
  CrawlResult,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
  WebScrapingEngine,
  makeSpiderConfig,
} from '@jambudipa/spider';
import { AuthLayer } from './auth-layer.js';
import { withCookies } from './with-cookies.js';

const program = Effect.gen(function* () {
  const engine = yield* WebScrapingEngine;
  const cookies = yield* CookieManager;

  // 1. Log in. The engine adds a CSRF token from the login page when it finds one.
  yield* engine.login({
    loginUrl: 'https://example.com/login',
    username: process.env.SITE_USERNAME ?? '',
    password: process.env.SITE_PASSWORD ?? '',
    // usernameField: 'email',            // when the form does not use "username"
    // additionalFields: { remember: '1' },
  });

  // 2. Crawl with the session cookies on every request.
  const config = makeSpiderConfig({
    maxPages: 20,
    httpAdapter: withCookies(cookies),
  });

  const sink = Sink.forEach((result: CrawlResult) =>
    Effect.sync(() => {
      if (CrawlResult.isOk(result)) {
        console.log(result.pageData.statusCode, result.pageData.url);
      }
    })
  );

  yield* Effect.gen(function* () {
    const spider = yield* SpiderService;
    yield* spider.crawl('https://example.com/account', sink);
  }).pipe(
    Effect.provide(
      SpiderService.layer.pipe(
        Layer.provide(
          Layer.mergeAll(SpiderConfig.layerWith(config), SpiderEventSinkNoop)
        )
      )
    )
  );
});

Effect.runPromise(program.pipe(Effect.provide(AuthLayer)));
```

`login` does these steps:

1. It sends a `GET` to `loginUrl` and looks for a CSRF token in the page.
2. It posts the form to `loginUrl`. If it found a token, it adds the token under the first of
   `csrf_token`, `_csrf`, `authenticity_token`, or `__RequestVerificationToken` that occurs in the
   login page, or `csrf_token` when none does.
3. It stores the cookies from the response and creates a session.

The default field names are `username` and `password`. Set `usernameField`, `passwordField`, and
`additionalFields` when the form differs.

### 4. Prove the session

`login` succeeds on any `200` response, so a page that re-displays the form with an error also
succeeds. Before a long crawl, check that a signed-in page really differs from the anonymous
one. See [How to validate a session](validate-a-session.md).

## Variations

### Reuse cookies across runs

`CookieManager.serialize` returns the jar as a string, and `deserialize` loads it. Save the jar
after login, and load it before you try a new login:

```typescript
import { readFile, writeFile } from 'node:fs/promises';
import { Effect } from 'effect';
import { CookieManager } from '@jambudipa/spider';

const COOKIE_FILE = './session-cookies.json';

export const saveCookies = Effect.gen(function* () {
  const cookies = yield* CookieManager;
  const data = yield* cookies.serialize();
  yield* Effect.tryPromise(() => writeFile(COOKIE_FILE, data, 'utf8'));
});

// Succeeds with true when it restored saved cookies, false when there were none.
export const loadCookies = Effect.gen(function* () {
  const cookies = yield* CookieManager;
  const data = yield* Effect.tryPromise(() => readFile(COOKIE_FILE, 'utf8')).pipe(
    Effect.orElseSucceed(() => undefined)
  );
  if (data === undefined) return false;
  yield* cookies.deserialize(data);
  return true;
});
```

The file holds live session cookies. Keep it out of version control.

### Bearer tokens instead of cookies

When the site gives you a token, send it in an `Authorization` header with the same adapter
pattern. `EnhancedHttpClient.post` sends a plain object as JSON:

```typescript
import { Effect, Schema } from 'effect';
import { EnhancedHttpClient, type HttpAdapter, defaultUndiciAdapter } from '@jambudipa/spider';

const TokenResponse = Schema.Struct({ access_token: Schema.String });

// Exchanges credentials for a bearer token.
export const getToken = Effect.gen(function* () {
  const http = yield* EnhancedHttpClient;
  const response = yield* http.post('https://example.com/api/login', {
    username: process.env.SITE_USERNAME ?? '',
    password: process.env.SITE_PASSWORD ?? '',
  });
  const body = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(TokenResponse))(response.body);
  return body.access_token;
});

// Sends the token with every page fetch.
export const withBearer = (token: string): HttpAdapter => ({
  fetch: (request) =>
    defaultUndiciAdapter.fetch({
      ...request,
      headers: { ...request.headers, Authorization: `Bearer ${token}` },
    }),
});
```

Pass `httpAdapter: withBearer(token)` to `makeSpiderConfig`, as in step 3.

### Logins with more than one step

Call `EnhancedHttpClient` once for each step. Each response's `Set-Cookie` headers go into the
shared jar, and later requests send them:

```typescript
import { Effect } from 'effect';
import { EnhancedHttpClient } from '@jambudipa/spider';

// Two-step login: each response's Set-Cookie headers go into the shared jar,
// and the next request sends them.
export const twoStepLogin = Effect.gen(function* () {
  const http = yield* EnhancedHttpClient;
  yield* http.submitForm('https://example.com/login', {
    username: process.env.SITE_USERNAME ?? '',
    password: process.env.SITE_PASSWORD ?? '',
  });
  yield* http.submitForm('https://example.com/login/otp', {
    code: process.env.SITE_OTP ?? '',
  });
});
```

### Login responses that redirect

`EnhancedHttpClient` follows redirects and stores `Set-Cookie` headers only from the final
response. A cookie that the site sets on the redirect response itself does not reach the jar.
If the session cookie is missing after login, inspect the login response in a browser, and add
the cookie with `CookieManager.setCookie(cookieString, url)`.

### Failed requests

`EnhancedHttpClient` fails with a `NetworkError` for any non-2xx response, with the status in
`statusCode`. It does not retry a 4xx response. It retries network errors, other statuses, and
timeouts up to 3 times by default, with exponential backoff from 1,000 ms; set `retries` and
`retryDelay` in the request options to change this. A request that exceeds `timeout` (default
30,000 ms) fails with a `TimeoutError`. A failed login form therefore usually surfaces as a
`NetworkError` with status 401 or 403.

### Sites that build pages with JavaScript

The HTTP clients do not run page scripts. For a client-rendered application, sign in with a
browser instead; see the [browser engine reference](../reference/browser-engine.md).

## Related

- [HTTP client reference](../reference/http-client.md) — `EnhancedHttpClient`, `CookieManager`,
  `SessionStore`, and `TokenExtractor`.
- [Web scraping engine reference](../reference/web-scraping-engine.md) — `login` and
  `LoginCredentials`.
- [State manager reference](../reference/state-manager.md) — stored tokens and `TokenType`.
- [HTTP adapter reference](../reference/http-adapter.md) — the `HttpAdapter` contract.
- [How to use a custom HTTP adapter](use-a-custom-http-adapter.md) — more adapter patterns.
- [How to handle robots.txt](handle-robots-txt.md) — robots rules for signed-in crawls.
