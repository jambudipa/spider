---
title: State manager
doc-type: reference
sources: [src/lib/StateManager/StateManager.service.ts, src/lib/StateManager/index.ts]
---

# State manager

> **TL;DR:** `StateManager` is an Effect service that holds tokens and simulated browser
> storage for one scraping workflow. It extracts CSRF and API tokens from markup and scripts,
> stores one token for each `TokenType` with an optional expiry, and keeps separate local and
> session storage maps. Provide it with `StateManagerLive` or build an instance with
> `makeStateManager`.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | `StateManager`, `StateManagerLive`, `makeStateManager`, `TokenType`, `CSRFTokenNotFoundError`, `APITokenNotFoundError`, `TokenNotFoundError`, `TokenExpiredError`, `StorageKeyNotFoundError` (values) |
| `@jambudipa/spider` | `StateManagerService`, `Token` (type-only) |

| Export | Kind | Purpose |
| --- | --- | --- |
| [`StateManager`](#statemanager) | service tag | The Effect context key for the service. |
| [`StateManagerService`](#statemanagerservice) | interface | The service operations. |
| [`StateManagerLive`](#statemanagerlive) | layer | Supplies one independent instance. |
| [`makeStateManager`](#makestatemanager) | function | Builds one independent instance. |
| [`TokenType`](#tokentype) | enum | The token purposes. |
| [`Token`](#token) | interface | One stored credential. |
| [`CSRFTokenNotFoundError`](#csrftokennotfounderror) | error | No CSRF token in the HTML. |
| [`APITokenNotFoundError`](#apitokennotfounderror) | error | No API token in the scripts. |
| [`TokenNotFoundError`](#tokennotfounderror) | error | No stored token of the requested type. |
| [`TokenExpiredError`](#tokenexpirederror) | error | The stored token has expired. |
| [`StorageKeyNotFoundError`](#storagekeynotfounderror) | error | No value for the storage key. |

## StateManager

The Effect service tag. Its identifier is `'StateManager'` and its shape is
`StateManagerService`.

<!-- snippet-check: context
{
  "before": [
    "import { StateManagerService } from '@jambudipa/spider'",
    "import { Context } from 'effect'"
  ]
}
-->
```ts
class StateManager extends Context.Service<StateManager, StateManagerService>()('StateManager') {}
```

**Requirements:** provide `StateManagerLive`, or a layer of your own, before you yield it.

```ts
import { Effect } from 'effect';
import { StateManager, StateManagerLive, TokenType } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const state = yield* StateManager;
  const csrf = yield* state.extractCSRFToken('<meta name="csrf-token" content="abc">');
  yield* state.storeToken(TokenType.CSRF, csrf, new Date(Date.now() + 60_000));
  return yield* state.getToken(TokenType.CSRF);
}).pipe(Effect.provide(StateManagerLive));
```

## StateManagerService

The operations of the service. Every operation has no service requirements.

<!-- snippet-check: context
{
  "before": [
    "import { APITokenNotFoundError, CSRFTokenNotFoundError, StorageKeyNotFoundError, TokenExpiredError, TokenNotFoundError, TokenType } from '@jambudipa/spider'",
    "import { Effect } from 'effect'"
  ]
}
-->
```ts
interface StateManagerService {
  extractCSRFToken: (html: string) => Effect.Effect<string, CSRFTokenNotFoundError>;
  extractAPIToken: (scripts: string[]) => Effect.Effect<string, APITokenNotFoundError>;
  storeToken: (type: TokenType, token: string, expiry?: Date) => Effect.Effect<void>;
  getToken: (type: TokenType) => Effect.Effect<string, TokenNotFoundError | TokenExpiredError>;
  isTokenValid: (type: TokenType) => Effect.Effect<boolean>;
  setLocalStorage: (key: string, value: string) => Effect.Effect<void>;
  getLocalStorage: (key: string) => Effect.Effect<string, StorageKeyNotFoundError>;
  clearLocalStorage: () => Effect.Effect<void>;
  setSessionStorage: (key: string, value: string) => Effect.Effect<void>;
  getSessionStorage: (key: string) => Effect.Effect<string, StorageKeyNotFoundError>;
  clearSessionStorage: () => Effect.Effect<void>;
  clearState: () => Effect.Effect<void>;
}
```

| Method | Returns | Failures | Contract |
| --- | --- | --- | --- |
| `extractCSRFToken(html)` | the token value | `CSRFTokenNotFoundError` | Returns the first match. Does not store the value. See the search order below. |
| `extractAPIToken(scripts)` | the token value | `APITokenNotFoundError` | Joins `scripts` with newlines and returns the first match. Does not store the value. See the search order below. |
| `storeToken(type, token, expiry?)` | `void` | none | Stores one token for `type` and replaces any earlier token of that type. `expiry` is optional; without it the token does not expire. |
| `getToken(type)` | the token value | `TokenNotFoundError`, `TokenExpiredError` | Fails when no token of `type` is stored, or when its expiry is earlier than now. |
| `isTokenValid(type)` | `boolean` | none | `true` when a token of `type` is stored and has not expired. |
| `setLocalStorage(key, value)` | `void` | none | Writes a value to the simulated local storage. |
| `getLocalStorage(key)` | the value | `StorageKeyNotFoundError` | `storageType` on the error is `'local'`. |
| `clearLocalStorage()` | `void` | none | Removes every local storage value. Tokens and session storage stay. |
| `setSessionStorage(key, value)` | `void` | none | Writes a value to the simulated session storage. |
| `getSessionStorage(key)` | the value | `StorageKeyNotFoundError` | `storageType` on the error is `'session'`. |
| `clearSessionStorage()` | `void` | none | Removes every session storage value. Tokens and local storage stay. |
| `clearState()` | `void` | none | Removes all tokens, local storage and session storage. |

`extractCSRFToken` search order:

1. The `content` or `value` attribute of the first element that matches one of these selectors,
   in this order: `meta[name="csrf-token"]`, `meta[name="_csrf"]`, `meta[name="csrf_token"]`,
   `meta[name="authenticity_token"]`, `input[name="csrf_token"]`, `input[name="_csrf"]`,
   `input[name="authenticity_token"]`, `input[name="__RequestVerificationToken"]`.
2. Inline scripts (`script` elements without `src`), matched against assignments to
   `window.csrfToken`, `csrf_token` / `csrf-token` / `csrftoken` (case-insensitive), `_token`,
   `authenticity_token` and `X-CSRF-Token`.

`extractAPIToken` search order:

1. Quoted assignments to `api_key` / `api-key` / `apikey`, `api_token` / `api-token` /
   `apitoken`, `X-Secret-Token`, `authorization: "Bearer …"`, `access_token` / `access-token` /
   `accesstoken` and `secret_key` / `secret-key` / `secretkey`. All except `X-Secret-Token`
   match case-insensitively.
2. Assignments of the form `window['…token…'] = '…'`, where the key contains `token` or
   `Token`.

```ts
import { Effect } from 'effect';
import { StateManager, StateManagerLive } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const state = yield* StateManager;
  yield* state.setLocalStorage('cart', '3');
  yield* state.setSessionStorage('step', '2');
  const cart = yield* state.getLocalStorage('cart');
  yield* state.clearState();
  return cart;
}).pipe(Effect.provide(StateManagerLive));
```

## StateManagerLive

A layer that supplies `StateManager`. Each build of the layer calls `makeStateManager`, so it
holds its own token and storage maps.

<!-- snippet-check: context
{
  "before": [
    "import { StateManager } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const StateManagerLive: Layer.Layer<StateManager>;
```

**Requirements:** none.

```ts
import { Effect } from 'effect';
import { StateManager, StateManagerLive, TokenType } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const state = yield* StateManager;
  return yield* state.isTokenValid(TokenType.API);
}).pipe(Effect.provide(StateManagerLive));
```

## makeStateManager

Builds one `StateManagerService` with empty token, local storage and session storage maps. Two
calls give two instances that share no state.

<!-- snippet-check: context
{
  "before": [
    "import { StateManagerService } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeStateManager: () => Effect.Effect<StateManagerService>;
```

**Returns:** a new service instance.

**Requirements:** none.

```ts
import { Effect } from 'effect';
import { makeStateManager, TokenType } from '@jambudipa/spider';

const isolated = Effect.gen(function* () {
  const a = yield* makeStateManager();
  const b = yield* makeStateManager();
  yield* a.storeToken(TokenType.AUTH, 'x');
  return yield* b.isTokenValid(TokenType.AUTH); // false
});
```

## TokenType

A string enum that names the purpose of a token. The state manager stores one token for each
member.

```ts
enum TokenType {
  CSRF = 'csrf',
  API = 'api',
  AUTH = 'auth',
  REFRESH = 'refresh',
}
```

| Member | Value | Meaning |
| --- | --- | --- |
| `CSRF` | `'csrf'` | Protects a form or request from cross-site request forgery. |
| `API` | `'api'` | Authorises an API request. |
| `AUTH` | `'auth'` | Represents an authenticated user session. |
| `REFRESH` | `'refresh'` | Obtains a replacement authentication token. |

```ts
import { TokenType } from '@jambudipa/spider';

const type: TokenType = TokenType.CSRF; // 'csrf'
```

## Token

One stored credential.

<!-- snippet-check: context
{
  "before": [
    "import { TokenType } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface Token {
  type: TokenType;
  value: string;
  expiry?: Date;
  scope?: string[];
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `type` | `TokenType` | Yes | The token purpose. |
| `value` | `string` | Yes | The opaque credential value. |
| `expiry` | `Date` | No | The time after which `getToken` fails with `TokenExpiredError`. |
| `scope` | `string[]` | No | Permission scopes from the issuer. `storeToken` does not set this field. |

```ts
import { TokenType, type Token } from '@jambudipa/spider';

const token: Token = { type: TokenType.API, value: 'k-123', scope: ['read'] };
```

## CSRFTokenNotFoundError

Tagged error `'CSRFTokenNotFoundError'`. `extractCSRFToken` fails with it when neither the
markup nor the inline scripts hold a supported CSRF token.

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | `'CSRF token not found in HTML'`. |

```ts
import { Effect } from 'effect';
import { StateManager, StateManagerLive } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const state = yield* StateManager;
  return yield* state.extractCSRFToken('<html></html>');
}).pipe(
  Effect.catchTag('CSRFTokenNotFoundError', () => Effect.succeed('')),
  Effect.provide(StateManagerLive)
);
```

## APITokenNotFoundError

Tagged error `'APITokenNotFoundError'`. `extractAPIToken` fails with it when no supported
assignment appears in the scripts.

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | `'API token not found in scripts'`. |

```ts
import { Effect } from 'effect';
import { StateManager, StateManagerLive } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const state = yield* StateManager;
  return yield* state.extractAPIToken(['const apiKey = "k-123";']);
}).pipe(
  Effect.catchTag('APITokenNotFoundError', (e) => Effect.succeed(`missing: ${e.message}`)),
  Effect.provide(StateManagerLive)
);
```

## TokenNotFoundError

Tagged error `'TokenNotFoundError'`. `getToken` fails with it when no token of the requested
type is stored.

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | `` `Token of type ${type} not found` ``. |
| `tokenType` | `TokenType` | The requested type. |

## TokenExpiredError

Tagged error `'TokenExpiredError'`. `getToken` fails with it when the stored token's `expiry` is
earlier than the current time.

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | `` `Token of type ${type} has expired` ``. |
| `tokenType` | `TokenType` | The requested type. |

```ts
import { Effect } from 'effect';
import { StateManager, StateManagerLive, TokenType } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const state = yield* StateManager;
  return yield* state.getToken(TokenType.API);
}).pipe(
  Effect.catchTags({
    TokenNotFoundError: (e) => Effect.succeed(`none for ${e.tokenType}`),
    TokenExpiredError: (e) => Effect.succeed(`expired ${e.tokenType}`),
  }),
  Effect.provide(StateManagerLive)
);
```

## StorageKeyNotFoundError

Tagged error `'StorageKeyNotFoundError'`. `getLocalStorage` and `getSessionStorage` fail with it
when the key has no value in the selected storage.

| Field | Type | Contract |
| --- | --- | --- |
| `message` | `string` | `` `Local storage key '${key}' not found` `` or `` `Session storage key '${key}' not found` ``. |
| `key` | `string` | The requested key. |
| `storageType` | `'local' \| 'session'` | The storage that was read. |

```ts
import { Effect } from 'effect';
import { StateManager, StateManagerLive } from '@jambudipa/spider';

const program = Effect.gen(function* () {
  const state = yield* StateManager;
  return yield* state.getSessionStorage('missing');
}).pipe(
  Effect.catchTag('StorageKeyNotFoundError', (e) => Effect.succeed(`${e.storageType}:${e.key}`)),
  Effect.provide(StateManagerLive)
);
```

## Related pages

- [HTTP client reference](./http-client.md) — `TokenExtractor` stores tokens through this service
- [Web scraping engine reference](./web-scraping-engine.md)
- [How to handle authentication](../how-to/authentication.md)
- [Errors reference](./errors.md)
