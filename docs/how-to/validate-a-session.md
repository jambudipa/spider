---
title: How to validate a signed-in session
doc-type: how-to
sources: [src/lib/SessionValidation/]
---

# How to validate a signed-in session

> **TL;DR:** Open the same protected route in a signed-in Playwright page and in an anonymous
> page from a separate browser context, then call `SessionValidationService.validate` with a
> marker that only a signed-in visitor sees. The result is valid only when the session sees
> the marker and the anonymous page does not. Without a marker, the service falls back to
> checking for a redirect, which works only on server-rendered sites.

## When you need this

Use this before an authenticated crawl, to prove that the cookies or storage state you
loaded still sign you in. A client-rendered site answers 200 at the same URL whether you are
signed in or not, so a status code or a redirect check cannot tell you.

## Prerequisites

- `@jambudipa/spider`, `effect`, and `playwright` installed.
- A signed-in browser state, for example a Playwright `storageState` file saved after a
  login. See [How to handle authentication](./authentication.md).
- A protected route, and something on it that only a signed-in visitor sees: an account
  menu, a "Sign out" link, or the account holder's name.

## Steps

1. **Create two browser contexts.** Load the signed-in state into one. Leave the other
   empty. Two pages from the same context share cookies and prove nothing.
2. **Declare the marker.** Give a `selector`, a `text`, or both. A selector counts when any
   element matches it. Text counts when it appears in the rendered text of `<body>`, so a
   string inside a `<script>` tag does not count. When you give both, either one counts.
3. **Call `validate`** with the session page, the anonymous page, and the request.
4. **Act on the result.** Check `valid`, and read `reason` to learn why.

```typescript
import { chromium } from 'playwright';
import { SessionValidationService } from '@jambudipa/spider';
import { Effect } from 'effect';

const program = Effect.gen(function* () {
  const browser = yield* Effect.acquireRelease(
    Effect.promise(() => chromium.launch()),
    (b) => Effect.promise(() => b.close())
  );

  const sessionContext = yield* Effect.promise(() =>
    browser.newContext({ storageState: 'auth/session.json' })
  );
  const anonymousContext = yield* Effect.promise(() => browser.newContext());
  const sessionPage = yield* Effect.promise(() => sessionContext.newPage());
  const anonymousPage = yield* Effect.promise(() => anonymousContext.newPage());

  const validation = yield* SessionValidationService;
  const result = yield* validation.validate(sessionPage, anonymousPage, {
    url: 'https://example.com/my-account',
    marker: { selector: '[data-testid="account-menu"]' },
    settleMs: 2500,
  });

  if (!result.valid) {
    yield* Effect.logWarning(`Session rejected: ${result.reason}`, result);
  }
  return result;
}).pipe(
  Effect.scoped,
  Effect.provide(SessionValidationService.layer)
);

const handled = program.pipe(
  Effect.catchTag('ValidationRouteUnreachableError', (e) =>
    Effect.logError(`The ${e.context} context could not load ${e.url}: ${e.cause}`)
  )
);

Effect.runPromise(handled);
```

The service visits the route in the session page first, then in the anonymous page, never
both at once. After each navigation it waits `settleMs` (default 1500 ms) before it reads the
marker, because a client-rendered page has an empty body when navigation finishes. Raise
`settleMs` when the marker mounts late.

## Read the verdict

With a marker declared:

| `reason` | `valid` | Meaning | What to do |
|---|---|---|---|
| `marker-seen-only-by-session` | `true` | The session saw the marker; the anonymous page did not. | Crawl with this session. |
| `marker-absent-from-session` | `false` | The session did not see the marker. | Sign in again, or raise `settleMs` if the marker mounts late. |
| `marker-not-discriminating` | `false` | Both pages saw the marker. | Choose a marker that signed-out visitors never see. |

`result.session` and `result.anonymous` hold the evidence: `finalUrl` (where each page ended
up after redirects) and `markerSeen`.

## Variations

### Validate against a server-rendered site with no marker

Omit `marker`. The service then compares each page's final URL with `request.url`:

| `reason` | `valid` | Meaning |
|---|---|---|
| `anonymous-redirected-away` | `true` | The anonymous page was redirected; the session stayed. |
| `session-redirected-away` | `false` | The session itself was redirected, so it is not signed in. |
| `no-protection-observed` | `false` | Neither page was redirected. Nothing was proven. |

```typescript
import type { Page } from 'playwright';
import { SessionValidationService } from '@jambudipa/spider';
import { Effect } from 'effect';

declare const sessionPage: Page;
declare const anonymousPage: Page;

const program = Effect.gen(function* () {
  const validation = yield* SessionValidationService;
  const result = yield* validation.validate(sessionPage, anonymousPage, {
    url: 'https://example.com/orders',
  });
  if (result.reason === 'no-protection-observed') {
    yield* Effect.logWarning('Neither context was redirected; declare a marker');
  }
  return result;
}).pipe(Effect.provide(SessionValidationService.layer));
```

The comparison is an exact string match. Pass `url` in the form the browser reports it,
for example `https://example.com/` rather than `https://example.com`, or an unchanged page
reads as a redirect. On a client-rendered site this fallback usually returns
`no-protection-observed`: declare a marker instead.

### Use a text marker

When the signed-in page has no stable selector, match on visible text:

<!-- snippet-check: context
{
  "before": [
    "import type { SessionValidationRequest } from '@jambudipa/spider'",
    "const request: SessionValidationRequest ="
  ],
  "after": [
    "void request"
  ]
}
-->
```typescript
{ url: 'https://example.com/my-account', marker: { text: 'Sign out' } }
```

### Handle an unreachable route

If either page fails to navigate, `validate` fails with `ValidationRouteUnreachableError`
instead of returning a verdict. Its `context` field (`'session'` or `'anonymous'`) names the
page that failed, and `cause` gives the browser's message. Treat it as a measurement failure,
not as a rejected session.

## Related

- [Session validation reference](../reference/session-validation.md) — every type, field,
  reason, and default.
- [How to handle authentication](./authentication.md) — sign in and keep the session.
- [How to discover requests that only an interaction reveals](./discover-interaction-revealed-requests.md)
  — sweep a signed-in page once the session is proven.
