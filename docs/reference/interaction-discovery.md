---
title: Interaction discovery
doc-type: reference
sources: [src/lib/InteractionDiscovery/InteractionDiscovery.service.ts]
---

# Interaction discovery

> **TL;DR:** `InteractionDiscoveryService.sweep` drives declared controls on a Playwright
> page in order, records the network requests that each control causes, and returns them
> with the control that revealed them. A sweep that has nothing to measure, or measures
> nothing, fails with a typed error instead of an empty success.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `InteractionDiscoveryService`, `InteractionDiscoveryServiceLayer`, `NoOracleDeclaredError`, `NoControlsDrivenError`, `NothingRevealedError`, `SweepNavigatedAwayError`, `SweepNavigationFailedError` |
| `@jambudipa/spider` (types only) | `InteractionControl`, `InteractionDiscoveryServiceInterface`, `InteractionSweepError`, `InteractionSweepOptions`, `InteractionSweepResult`, `RevealedRequest`, `SkippedControl` |

The caller supplies the Playwright `Page`. `playwright` is not a dependency of
`@jambudipa/spider`; install it separately. See [Browser engine](./browser-engine.md#playwright-dependency).

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`InteractionControl`](#interactioncontrol) | interface | A control to drive |
| [`InteractionSweepOptions`](#interactionsweepoptions) | interface | Filter, timing, and navigation options |
| [`RevealedRequest`](#revealedrequest) | interface | One observed request |
| [`SkippedControl`](#skippedcontrol) | interface | A control that could not be driven |
| [`InteractionSweepResult`](#interactionsweepresult) | interface | The result of a successful sweep |
| [`InteractionDiscoveryServiceInterface`](#interactiondiscoveryserviceinterface) | interface | The `sweep` operation |
| [`InteractionDiscoveryService`](#interactiondiscoveryservice) | service key | Effect service tag |
| [`InteractionDiscoveryServiceLayer`](#interactiondiscoveryservicelayer) | layer | Default layer |
| [`InteractionSweepError`](#interactionsweeperror) | type | Union of all sweep failures |
| [`NoOracleDeclaredError`](#nooracledeclarederror) | error | No controls declared |
| [`NoControlsDrivenError`](#nocontrolsdrivenerror) | error | No declared control could be driven |
| [`NothingRevealedError`](#nothingrevealederror) | error | Controls ran and no request was kept |
| [`SweepNavigatedAwayError`](#sweepnavigatedawayerror) | error | A control changed the page URL |
| [`SweepNavigationFailedError`](#sweepnavigationfailederror) | error | The sweep's own navigation failed |

## InteractionControl

A control that a person operates in place, such as a tab, a disclosure, a lightbox
trigger, a "load more" button, or a play button. A control that navigates to another URL
fails the sweep with [`SweepNavigatedAwayError`](#sweepnavigatedawayerror).

```ts
interface InteractionControl {
  readonly id: string;
  readonly label: string;
  readonly selector: string;
  readonly settleMs?: number;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `id` | `string` | Yes | — | Caller-chosen identity. Copied into `revealedBy.id` of each request the control reveals. |
| `label` | `string` | Yes | — | Human-readable name. Copied into `revealedBy.label`. |
| `selector` | `string` | Yes | — | Playwright locator selector. The sweep clicks the first match. |
| `settleMs` | `number` | No | `InteractionSweepOptions.settleMs`, else `1500` | Milliseconds to wait after the click before the next control. |

## InteractionSweepOptions

<!-- snippet-check: context
{
  "before": [
    "import { RevealedRequest } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface InteractionSweepOptions {
  readonly include?: (request: RevealedRequest) => boolean;
  readonly settleMs?: number;
  readonly baselineMs?: number;
  readonly navigateTo?: string;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `include` | `(request: RevealedRequest) => boolean` | No | Keeps every request whose `resourceType` is not `'document'` | Decides which observed requests to keep. A rejected request is not recorded and does not count as seen. |
| `settleMs` | `number` | No | `1500` | Settle window for controls that do not set their own `settleMs`. Milliseconds. |
| `baselineMs` | `number` | No | `0` | Milliseconds to observe before the first control. Requests in this window have no `revealedBy`. |
| `navigateTo` | `string` | No | — | URL that the sweep opens first, with the listener already attached. Uses `page.goto` with `waitUntil: 'commit'`. When absent, the sweep measures the page as given. |

## RevealedRequest

A network request observed during a sweep.

```ts
interface RevealedRequest {
  readonly url: string;
  readonly method: string;
  readonly resourceType: string;
  readonly revealedBy?: { readonly id: string; readonly label: string };
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `url` | `string` | The absolute URL requested. |
| `method` | `string` | The HTTP method. |
| `resourceType` | `string` | Playwright's resource type, for example `xhr`, `media`, or `image`. |
| `revealedBy` | `{ id: string; label: string }` | Optional. The control whose window was open when the request started. Absent for a request outside every control window, for example during `baselineMs` or after `navigateTo`. |

A control window opens just before the click and closes after the settle wait, or when
the click fails.

## SkippedControl

A declared control that the sweep could not drive.

```ts
interface SkippedControl {
  readonly id: string;
  readonly label: string;
  readonly reason: string;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `id` | `string` | The control's `id`. |
| `label` | `string` | The control's `label`. |
| `reason` | `string` | The message of the click failure. The click has a 5000 ms timeout. |

## InteractionSweepResult

The result of a successful sweep.

<!-- snippet-check: context
{
  "before": [
    "import { RevealedRequest, SkippedControl } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface InteractionSweepResult {
  readonly requests: readonly RevealedRequest[];
  readonly driven: readonly { readonly id: string; readonly label: string }[];
  readonly skipped: readonly SkippedControl[];
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `requests` | `readonly RevealedRequest[]` | Kept requests, in observation order. Deduplicated by method and URL; the first observation wins. A request to the URL under measurement is never recorded. Contains at least one entry. |
| `driven` | `readonly { id; label }[]` | Controls clicked successfully, in declaration order. Contains at least one entry. |
| `skipped` | `readonly SkippedControl[]` | Controls whose click failed. |

## InteractionDiscoveryServiceInterface

<!-- snippet-check: context
{
  "before": [
    "import { InteractionControl, InteractionSweepError, InteractionSweepOptions, InteractionSweepResult } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "import type { Page } from 'playwright'"
  ]
}
-->
```ts
interface InteractionDiscoveryServiceInterface {
  sweep: (
    page: Page,
    controls: readonly InteractionControl[],
    options?: InteractionSweepOptions
  ) => Effect.Effect<InteractionSweepResult, InteractionSweepError>;
}
```

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `page` | `Page` (Playwright) | Yes | The page to measure. The caller owns its lifetime. |
| `controls` | `readonly InteractionControl[]` | Yes | Driven one at a time, in order. |
| `options` | `InteractionSweepOptions` | No | See [`InteractionSweepOptions`](#interactionsweepoptions). |

The sweep runs these steps:

1. Fail with `NoOracleDeclaredError` when `controls` is empty.
2. Attach a `request` listener to `page`.
3. Open `navigateTo` when it is set. Fail with `SweepNavigationFailedError` when the
   navigation fails.
4. Wait `baselineMs` when it is greater than zero.
5. For each control, click the first match of `selector` and wait its settle window. Add
   the control to `skipped` when the click fails, and continue.
6. After each successful click, fail with `SweepNavigatedAwayError` when `page.url()`
   differs from the URL under measurement.
7. Fail with `NoControlsDrivenError` when no control was driven.
8. Fail with `NothingRevealedError` when no request was kept.
9. Remove the listener. This step runs on success, failure, and interruption.

**Returns:** an [`InteractionSweepResult`](#interactionsweepresult).

**Failures:** [`InteractionSweepError`](#interactionsweeperror).

**Requirements:** none.

## InteractionDiscoveryService

The Effect service key. Its identifier is `'@jambudipa.io/InteractionDiscoveryService'`.
The service has no dependencies and no configuration.

<!-- snippet-check: skip signature shorthand: abbreviated Context.Service header without the service key -->
```ts
class InteractionDiscoveryService extends Context.Service<InteractionDiscoveryService>() {
  static readonly layer: Layer.Layer<InteractionDiscoveryService>;
}
```

```ts
import { InteractionDiscoveryService } from '@jambudipa/spider';
import { Effect } from 'effect';
import type { Page } from 'playwright';

const discover = (page: Page) =>
  Effect.gen(function* () {
    const discovery = yield* InteractionDiscoveryService;
    const result = yield* discovery.sweep(
      page,
      [
        { id: 'tab-docs', label: 'Documents', selector: '#tab-docs' },
        { id: 'gallery-1', label: 'Gallery, first image', selector: '.thumb:first-child' },
      ],
      {
        include: (r) => r.resourceType === 'xhr' || r.resourceType === 'media',
        navigateTo: 'https://example.com/listing',
        baselineMs: 1000,
      }
    );
    return result.requests.map((r) => `${r.url} ${r.revealedBy?.label ?? '(in markup)'}`);
  }).pipe(Effect.provide(InteractionDiscoveryService.layer));
```

## InteractionDiscoveryServiceLayer

The default layer. It is the same value as `InteractionDiscoveryService.layer`.

<!-- snippet-check: context
{
  "before": [
    "import { InteractionDiscoveryService } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const InteractionDiscoveryServiceLayer: Layer.Layer<InteractionDiscoveryService>
```

## InteractionSweepError

The union of every failure of `sweep`. Each member is a tagged error, so
`Effect.catchTag` can select one by its `_tag`.

<!-- snippet-check: context
{
  "before": [
    "import { NoControlsDrivenError, NoOracleDeclaredError, NothingRevealedError, SweepNavigatedAwayError, SweepNavigationFailedError } from '@jambudipa/spider'"
  ]
}
-->
```ts
type InteractionSweepError =
  | NoOracleDeclaredError
  | NoControlsDrivenError
  | NothingRevealedError
  | SweepNavigatedAwayError
  | SweepNavigationFailedError;
```

| `_tag` | Condition |
| --- | --- |
| `'NoOracleDeclaredError'` | `controls` is empty. |
| `'SweepNavigationFailedError'` | `navigateTo` is set and `page.goto` failed. |
| `'SweepNavigatedAwayError'` | A control changed the page URL. |
| `'NoControlsDrivenError'` | Every declared control failed to click. |
| `'NothingRevealedError'` | At least one control ran and no request was kept. |

```ts
import { InteractionDiscoveryService, type InteractionControl } from '@jambudipa/spider';
import { Effect } from 'effect';
import type { Page } from 'playwright';

const sweepOrEmpty = (page: Page, controls: readonly InteractionControl[]) =>
  Effect.gen(function* () {
    const discovery = yield* InteractionDiscoveryService;
    return yield* discovery.sweep(page, controls);
  }).pipe(
    Effect.map((result) => result.requests),
    Effect.catchTag('NothingRevealedError', (error) =>
      Effect.logWarning(error.message).pipe(Effect.as([]))
    )
  );
```

## NoOracleDeclaredError

No controls were declared, so the sweep attempted nothing.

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
class NoOracleDeclaredError extends Data.TaggedError('NoOracleDeclaredError')<{
  readonly message: string;
}> {
  static create(): NoOracleDeclaredError;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'NoOracleDeclaredError'` | Discriminant. |
| `message` | `string` | Fixed text that asks the caller to declare at least one control. |

## NoControlsDrivenError

Controls were declared, and every click failed.

<!-- snippet-check: context
{
  "before": [
    "import { SkippedControl } from '@jambudipa/spider'",
    "import { Data } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
class NoControlsDrivenError extends Data.TaggedError('NoControlsDrivenError')<{
  readonly message: string;
  readonly skipped: readonly SkippedControl[];
}> {
  static create(skipped: readonly SkippedControl[]): NoControlsDrivenError;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'NoControlsDrivenError'` | Discriminant. |
| `message` | `string` | Lists each skipped control as `label (id): reason`. |
| `skipped` | `readonly SkippedControl[]` | Every declared control, with its failure reason. |

## NothingRevealedError

At least one control was driven, and the sweep kept no request.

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
class NothingRevealedError extends Data.TaggedError('NothingRevealedError')<{
  readonly message: string;
  readonly driven: readonly { readonly id: string; readonly label: string }[];
}> {
  static create(
    driven: readonly { readonly id: string; readonly label: string }[]
  ): NothingRevealedError;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'NothingRevealedError'` | Discriminant. |
| `message` | `string` | Names the driven controls and states that no requests were observed. |
| `driven` | `readonly { id; label }[]` | The controls that were driven. |

## SweepNavigatedAwayError

A control changed the URL of the page under measurement. The sweep stops at that control.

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
class SweepNavigatedAwayError extends Data.TaggedError('SweepNavigatedAwayError')<{
  readonly message: string;
  readonly controlId: string;
  readonly from: string;
  readonly to: string;
}> {
  static create(controlId: string, from: string, to: string): SweepNavigatedAwayError;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'SweepNavigatedAwayError'` | Discriminant. |
| `message` | `string` | Names the control and both URLs. |
| `controlId` | `string` | The `id` of the control that navigated. |
| `from` | `string` | The URL under measurement. |
| `to` | `string` | The URL after the control ran. |

## SweepNavigationFailedError

The navigation to `navigateTo` failed, so no page was measured.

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
class SweepNavigationFailedError extends Data.TaggedError('SweepNavigationFailedError')<{
  readonly message: string;
  readonly url: string;
  readonly cause: string;
}> {
  static create(url: string, cause: unknown): SweepNavigationFailedError;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `_tag` | `'SweepNavigationFailedError'` | Discriminant. |
| `message` | `string` | Names the URL and the cause. |
| `url` | `string` | The `navigateTo` value. |
| `cause` | `string` | The `message` of an `Error` cause, or `String(cause)` otherwise. |

## Related pages

- [How to discover interaction-revealed requests](../how-to/discover-interaction-revealed-requests.md)
- [About interaction-driven discovery](../explanation/interaction-driven-discovery.md)
- [Link extractor](./link-extractor.md) reads identities from delivered markup.
- [Browser engine](./browser-engine.md) can create the Playwright page.
