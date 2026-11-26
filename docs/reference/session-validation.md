---
title: Session validation
doc-type: reference
sources: [src/lib/SessionValidation/SessionValidation.service.ts]
---

# Session validation

> **TL;DR:** `SessionValidationService.validate` visits one route in a signed-in Playwright
> page and in an anonymous Playwright page, and compares what each one saw. With a declared
> signed-in marker, the verdict rests on the marker; without one, it rests on redirects. The
> result carries the verdict, a reason, and the evidence from both pages.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `SessionValidationService`, `SessionValidationServiceLayer`, `ValidationRouteUnreachableError` |
| `@jambudipa/spider` (types only) | `ContextEvidence`, `SessionValidationReason`, `SessionValidationRequest`, `SessionValidationResult`, `SessionValidationServiceInterface`, `SignedInMarker` |

The caller supplies both Playwright pages. `playwright` is not a dependency of
`@jambudipa/spider`; install it separately. See [Browser engine](./browser-engine.md#playwright-dependency).

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`SignedInMarker`](#signedinmarker) | interface | Evidence that only a signed-in page shows |
| [`SessionValidationRequest`](#sessionvalidationrequest) | interface | Route, marker, and settle time |
| [`ContextEvidence`](#contextevidence) | interface | What one page observed |
| [`SessionValidationReason`](#sessionvalidationreason) | type | Why the verdict holds |
| [`SessionValidationResult`](#sessionvalidationresult) | interface | Verdict and evidence |
| [`SessionValidationServiceInterface`](#sessionvalidationserviceinterface) | interface | The `validate` operation |
| [`SessionValidationService`](#sessionvalidationservice) | service key | Effect service tag |
| [`SessionValidationServiceLayer`](#sessionvalidationservicelayer) | layer | Default layer |
| [`ValidationRouteUnreachableError`](#validationrouteunreachableerror) | error | A page could not reach the route |

## SignedInMarker

What a signed-in page shows and a signed-out page does not. Declare `text`, `selector`, or
both. When both are declared, either one being present counts as the marker being seen.
The service never infers a marker.

```ts
interface SignedInMarker {
  readonly text?: string;
  readonly selector?: string;
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `selector` | `string` | No | Seen when at least one element matches. Checked first. |
| `text` | `string` | No | Seen when the rendered text of `body` (`innerText`) contains it. Text inside a `<script>` element does not count. |

A failure while reading either check counts as "not seen". A marker with neither field is
never seen.

## SessionValidationRequest

<!-- snippet-check: context
{
  "before": [
    "import { SignedInMarker } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface SessionValidationRequest {
  readonly url: string;
  readonly marker?: SignedInMarker;
  readonly settleMs?: number;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `url` | `string` | Yes | — | The route that both pages visit. Also the value the redirect rule compares against. |
| `marker` | `SignedInMarker` | No | — | Selects the marker rule. When absent, the redirect rule applies. |
| `settleMs` | `number` | No | `1500` | Milliseconds to wait after navigation before reading the final URL and the marker. |

## ContextEvidence

What one page observed on the validation route.

```ts
interface ContextEvidence {
  readonly finalUrl: string;
  readonly markerSeen?: boolean;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `finalUrl` | `string` | `page.url()` after the settle wait, so after any redirect. |
| `markerSeen` | `boolean` | Optional. Whether the marker was seen. Absent when the request declared no marker. |

## SessionValidationReason

The reason for the value of `SessionValidationResult.valid`.

```ts
type SessionValidationReason =
  | 'marker-seen-only-by-session'
  | 'marker-absent-from-session'
  | 'marker-not-discriminating'
  | 'anonymous-redirected-away'
  | 'session-redirected-away'
  | 'no-protection-observed';
```

| Reason | Rule | `valid` | Condition |
| --- | --- | --- | --- |
| `'marker-seen-only-by-session'` | Marker | `true` | The session page saw the marker and the anonymous page did not. |
| `'marker-absent-from-session'` | Marker | `false` | The session page did not see the marker. |
| `'marker-not-discriminating'` | Marker | `false` | Both pages saw the marker. |
| `'session-redirected-away'` | Redirect | `false` | The session page's `finalUrl` differs from `url`. |
| `'anonymous-redirected-away'` | Redirect | `true` | The session page stayed on `url` and the anonymous page's `finalUrl` differs from `url`. |
| `'no-protection-observed'` | Redirect | `false` | Both pages stayed on `url`. |

The rules are checked in table order within each rule. The redirect rule compares
`finalUrl` with `url` as exact strings.

## SessionValidationResult

<!-- snippet-check: context
{
  "before": [
    "import { ContextEvidence, SessionValidationReason } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface SessionValidationResult {
  readonly valid: boolean;
  readonly reason: SessionValidationReason;
  readonly session: ContextEvidence;
  readonly anonymous: ContextEvidence;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `valid` | `boolean` | Whether the session was proven to be signed in. |
| `reason` | `SessionValidationReason` | The condition that set `valid`. |
| `session` | `ContextEvidence` | What the signed-in page observed. |
| `anonymous` | `ContextEvidence` | What the anonymous page observed. |

## SessionValidationServiceInterface

<!-- snippet-check: context
{
  "before": [
    "import { SessionValidationRequest, SessionValidationResult, ValidationRouteUnreachableError } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "import type { Page } from 'playwright'"
  ]
}
-->
```ts
interface SessionValidationServiceInterface {
  validate: (
    session: Page,
    anonymous: Page,
    request: SessionValidationRequest
  ) => Effect.Effect<SessionValidationResult, ValidationRouteUnreachableError>;
}
```

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `session` | `Page` (Playwright) | Yes | A page in the authenticated browser context. |
| `anonymous` | `Page` (Playwright) | Yes | A page in a browser context with no credentials. Two pages from the same context compare a context with itself and prove nothing. |
| `request` | `SessionValidationRequest` | Yes | The route and the evidence to check. |

For each page in turn, the session page first and the anonymous page second, the service
runs these steps:

1. Call `page.goto(url)` with `waitUntil: 'domcontentloaded'`.
2. Wait `settleMs` milliseconds with `Effect.sleep`.
3. Read `page.url()` as `finalUrl`.
4. Read the marker, when the request declares one.

The two visits run in sequence, never at the same time. The service does not close either
page.

**Returns:** a [`SessionValidationResult`](#sessionvalidationresult). A rejected session is
a successful result with `valid: false`, not a failure.

**Failures:** [`ValidationRouteUnreachableError`](#validationrouteunreachableerror) when
`page.goto` fails for either page.

**Requirements:** none.

## SessionValidationService

The Effect service key. Its identifier is `'@jambudipa.io/SessionValidationService'`. The
service has no dependencies and does not configure either page.

<!-- snippet-check: skip signature shorthand: abbreviated Context.Service header without the service key -->
```ts
class SessionValidationService extends Context.Service<SessionValidationService>() {
  static readonly layer: Layer.Layer<SessionValidationService>;
}
```

```ts
import { SessionValidationService } from '@jambudipa/spider';
import { Effect } from 'effect';
import type { Page } from 'playwright';

const checkSession = (sessionPage: Page, anonymousPage: Page) =>
  Effect.gen(function* () {
    const validation = yield* SessionValidationService;
    const result = yield* validation.validate(sessionPage, anonymousPage, {
      url: 'https://example.com/my-account',
      marker: { selector: '[data-testid="account-menu"]' },
      settleMs: 2000,
    });
    if (!result.valid) {
      yield* Effect.logWarning(`Session rejected: ${result.reason}`);
    }
    return result;
  }).pipe(Effect.provide(SessionValidationService.layer));
```

## SessionValidationServiceLayer

The default layer. It is the same value as `SessionValidationService.layer`.

<!-- snippet-check: context
{
  "before": [
    "import { SessionValidationService } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const SessionValidationServiceLayer: Layer.Layer<SessionValidationService>
```

## ValidationRouteUnreachableError

One of the two pages could not reach the validation route. The error reports a failed
measurement, not a verdict about the session.

<!-- snippet-check: context
{
  "before": [
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class ValidationRouteUnreachableError extends Data.TaggedError(
  'ValidationRouteUnreachableError'
)<{
  readonly message: string;
  readonly url: string;
  readonly context: 'session' | 'anonymous';
  readonly cause: string;
}> {
  static create(
    url: string,
    context: 'session' | 'anonymous',
    cause: unknown
  ): ValidationRouteUnreachableError;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'ValidationRouteUnreachableError'` | Discriminant. |
| `message` | `string` | Names the page, the URL, and the cause. |
| `url` | `string` | The validation route. |
| `context` | `'session' \| 'anonymous'` | The page whose navigation failed. |
| `cause` | `string` | The `message` of an `Error` cause, or `String(cause)` otherwise. |

## Related pages

- [How to validate a session](../how-to/validate-a-session.md)
- [How to handle authentication](../how-to/authentication.md)
- [Web scraping engine](./web-scraping-engine.md) covers HTTP login and sessions.
- [Browser engine](./browser-engine.md) can create Playwright pages.
