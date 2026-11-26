---
title: How to discover requests that only an interaction reveals
doc-type: how-to
sources: [src/lib/InteractionDiscovery/, src/lib/BrowserEngine/]
---

# How to discover requests that only an interaction reveals

> **TL;DR:** Declare the in-place controls a person would operate, then hand a Playwright page
> and those controls to `InteractionDiscoveryService.sweep`. The sweep drives each control and
> returns every request it observed, each credited to the control that revealed it. Narrow the
> results with `include`, capture in-markup requests with `navigateTo` and `baselineMs`, and
> handle the five typed sweep errors rather than treating an empty result as success.

## When you need this

Use a sweep when a client-rendered page fetches its documents, images, or API payloads only
after a tab, a "load more" button, a lightbox, or a play button is operated. Link extraction
reads the delivered markup and finds nothing there. For pages whose links are in the markup,
use [link extraction](./data-extraction.md) instead.

## Prerequisites

- `@jambudipa/spider` and `effect` installed.
- Playwright installed in your project (`npm install playwright`, then
  `npx playwright install chromium`). The package loads it only when a browser is launched.
- A CSS selector for each control you want driven. Each control must act in place; it must
  not navigate the page to another URL.

## Steps

1. **Declare the controls.** Give each one a stable `id`, a human-readable `label`, and a
   `selector`. The sweep clicks the first element the selector matches and waits up to five
   seconds for that click to succeed. The `label` is
   copied onto every request the control reveals, so choose the name a person would use.
2. **Get a page.** The example below uses the package's `BrowserEngineService`; any
   Playwright `Page` works.
3. **Run the sweep** with `navigateTo` set, so the ledger is attached before the page loads.
4. **Read the result.** `requests` holds the observed requests, deduplicated by method and
   URL. `driven` lists the controls that ran; `skipped` lists the ones that could not, with
   the browser's reason.

```typescript
import {
  BrowserEngineLive,
  InteractionDiscoveryService,
  withBrowser,
} from '@jambudipa/spider';
import { Effect, Layer } from 'effect';

const program = withBrowser((engine) =>
  Effect.gen(function* () {
    const discovery = yield* InteractionDiscoveryService;
    const page = yield* engine.createPage();

    const result = yield* discovery.sweep(
      page,
      [
        { id: 'tab-docs', label: 'Documents', selector: '#tab-docs' },
        {
          id: 'gallery-1',
          label: 'Gallery, first image',
          selector: '.thumb:first-child',
          settleMs: 3000,
        },
      ],
      {
        navigateTo: 'https://example.com/listing/42',
        include: (r) => r.resourceType === 'xhr' || r.resourceType === 'fetch',
      }
    );

    for (const request of result.requests) {
      console.log(request.method, request.url, request.revealedBy?.label);
    }
    for (const skipped of result.skipped) {
      console.warn(`Skipped ${skipped.label}: ${skipped.reason}`);
    }
    return result;
  })
);

Effect.runPromise(
  program.pipe(
    Effect.provide(
      Layer.mergeAll(BrowserEngineLive, InteractionDiscoveryService.layer)
    )
  )
);
```

`withBrowser` closes the page, context, and browser when the program ends, whether it
succeeds or fails.

Each control waits for its settle window after the click before the next control runs. The
window is the control's own `settleMs`, else the sweep's `settleMs`, else 1500 ms. Raise it
for a control whose requests start late; a window that closes too early credits nothing to
that control.

## Variations

### Keep only the requests you care about

The sweep keeps every request except the page's own document by default. Pass `include` to
narrow it. The predicate receives a `RevealedRequest` with `url`, `method`, `resourceType`,
and `revealedBy`, so you can filter on any of them:

<!-- snippet-check: context
{
  "before": [
    "import type { InteractionSweepOptions } from '@jambudipa/spider'",
    "const options: InteractionSweepOptions = {"
  ],
  "after": [
    "}",
    "void options"
  ]
}
-->
```typescript
include: (r) => r.resourceType === 'media' || r.url.includes('/api/documents'),
```

`resourceType` is Playwright's classification: `xhr`, `fetch`, `image`, `media`, `script`,
`stylesheet`, `font`, and so on. A request the predicate rejects is not recorded at all.

### Capture the requests the delivered markup makes

An `<img src>` or `<video src>` in the markup is requested while the document parses. To see
those, let the sweep navigate (`navigateTo`) and observe for a while before the first control
runs (`baselineMs`, default 0). The sweep navigates with Playwright's `commit` wait state, so
the ledger is listening from the first byte. Requests in the baseline window carry no
`revealedBy`:

```typescript
import type { Page } from 'playwright';
import { InteractionDiscoveryService } from '@jambudipa/spider';
import { Effect } from 'effect';

declare const page: Page;

const program = Effect.gen(function* () {
  const discovery = yield* InteractionDiscoveryService;

  const result = yield* discovery.sweep(
    page,
    [{ id: 'play', label: 'Play trailer', selector: 'button.play' }],
    {
      navigateTo: 'https://example.com/film/7',
      baselineMs: 2000,
      include: (r) => r.resourceType === 'media' || r.resourceType === 'image',
    }
  );

  const inMarkup = result.requests.filter((r) => r.revealedBy === undefined);
  const revealed = result.requests.filter((r) => r.revealedBy !== undefined);
  return { inMarkup, revealed };
}).pipe(Effect.provide(InteractionDiscoveryService.layer));
```

If you navigate the page yourself and then sweep without `navigateTo`, the in-markup requests
have already happened and the sweep cannot see them.

A request is recorded once, at its first sighting. If the page requests a URL in the baseline
window and a control requests it again, it stays unattributed.

### Handle each way a sweep can fail

A sweep never returns an empty result. It fails with one of five tagged errors, all exported
from `@jambudipa/spider`. Handle them with `Effect.catchTags`:

| Error | What happened | What to do |
|---|---|---|
| `NoOracleDeclaredError` | You passed an empty control list. | Declare at least one control, or use link extraction. |
| `NoControlsDrivenError` | Every control failed to click. `skipped` gives each reason. | Fix the selectors, or wait for the controls to render first. |
| `NothingRevealedError` | Controls ran and no request passed `include`. `driven` lists them. | Raise `settleMs`, or loosen `include`. |
| `SweepNavigatedAwayError` | A control changed the page URL. `controlId`, `from`, and `to` say which and where. | Remove that control, or sweep its destination as its own page. |
| `SweepNavigationFailedError` | The `navigateTo` load failed. `url` and `cause` say why. | Treat it as a local or network failure, not a verdict on the target. |

```typescript
import type { Page } from 'playwright';
import {
  InteractionDiscoveryService,
  type InteractionControl,
  type InteractionSweepResult,
} from '@jambudipa/spider';
import { Effect, Option } from 'effect';

declare const page: Page;
declare const controls: readonly InteractionControl[];

const sweepOrExplain = Effect.gen(function* () {
  const discovery = yield* InteractionDiscoveryService;
  return yield* discovery.sweep(page, controls, {
    navigateTo: 'https://example.com/listing/42',
  });
}).pipe(
  Effect.map(Option.some<InteractionSweepResult>),
  Effect.catchTags({
    NoOracleDeclaredError: (e) =>
      Effect.logError(`Nothing to sweep: ${e.message}`).pipe(Effect.as(Option.none())),
    NoControlsDrivenError: (e) =>
      Effect.forEach(e.skipped, (s) =>
        Effect.logWarning(`${s.label} (${s.id}): ${s.reason}`)
      ).pipe(Effect.as(Option.none())),
    NothingRevealedError: (e) =>
      Effect.logWarning(
        `Drove ${e.driven.map((d) => d.label).join(', ')} and saw nothing`
      ).pipe(Effect.as(Option.none())),
    SweepNavigatedAwayError: (e) =>
      Effect.logWarning(
        `${e.controlId} navigated from ${e.from} to ${e.to}; sweep it on its own page`
      ).pipe(Effect.as(Option.none())),
    SweepNavigationFailedError: (e) =>
      Effect.logError(`Could not load ${e.url}: ${e.cause}`).pipe(
        Effect.as(Option.none())
      ),
  }),
  Effect.provide(InteractionDiscoveryService.layer)
);
```

A control that fails to click does not fail the sweep on its own. It lands in `skipped`, and
the sweep goes on to the next control. The sweep fails with `NoControlsDrivenError` only when
no control ran at all.

The navigated-away check compares the full page URL before and after each control, so a
control that changes only the URL fragment (`#section`) also counts as navigating away.

## Related

- [Interaction discovery reference](../reference/interaction-discovery.md) — every type,
  option, default, and error.
- [Browser engine reference](../reference/browser-engine.md) — `BrowserEngineService`,
  `withBrowser`, and `BrowserEngineWithConfig`.
- [Why interaction-driven discovery works this way](../explanation/interaction-driven-discovery.md)
  — the reasons behind the in-place rule, unattributed requests, and the refusal to return
  empty results.
- [How to validate a session](./validate-a-session.md) — prove a signed-in page before you
  sweep it.
