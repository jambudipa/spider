---
title: Browser engine
doc-type: reference
sources: [src/lib/BrowserEngine/BrowserEngine.service.ts, src/lib/errors/effect-errors.ts, package.json]
---

# Browser engine

> **TL;DR:** The browser engine wraps a Playwright Chromium browser in an Effect service.
> It holds one browser, one context, and one current page, and exposes navigation, input,
> evaluation, HTML, and screenshot operations as Effects that fail with `BrowserError` or
> `PageError`. Provide it with `BrowserEngineLive` or `BrowserEngineWithConfig`, and use
> `withBrowser` to close the browser when the work ends.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `BrowserEngineService`, `BrowserEngineLive`, `BrowserEngineWithConfig`, `DEFAULT_BROWSER_ENGINE_CONFIG`, `makeBrowserEngine`, `withBrowser` |
| `@jambudipa/spider` (types only) | `BrowserEngineConfig`, `BrowserEngineServiceInterface`, `PageElement` |

## Playwright dependency

`playwright` is not a dependency or a peer dependency of `@jambudipa/spider`. It appears
only in the package's development dependencies. A consumer who uses the browser engine
installs `playwright` and its Chromium browser binary separately.

- The engine imports `playwright` dynamically on the first `launch` or `createPage` call.
  Other exports of the package load without it.
- When the import fails, the operation fails with `BrowserError` whose `operation` is
  `'launch'` and whose `cause` is `'Playwright not installed'`.
- The public types reference Playwright's `Page` type, so TypeScript consumers of
  `createPage` need the `playwright` type declarations.
- The engine launches Chromium only. No option selects another browser.

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`BrowserEngineConfig`](#browserengineconfig) | interface | Browser and context settings |
| [`DEFAULT_BROWSER_ENGINE_CONFIG`](#default_browser_engine_config) | constant | Values used for unset settings |
| [`PageElement`](#pageelement) | interface | Shape of an element read by selector |
| [`BrowserEngineServiceInterface`](#browserengineserviceinterface) | interface | Operations the service provides |
| [`makeBrowserEngine`](#makebrowserengine) | function | Builds an engine bound to a configuration |
| [`BrowserEngineService`](#browserengineservice) | service key | Effect service tag for the engine |
| [`BrowserEngineLive`](#browserenginelive) | layer | Engine with the default configuration |
| [`BrowserEngineWithConfig`](#browserenginewithconfig) | function | Layer for an engine with a custom configuration |
| [`withBrowser`](#withbrowser) | function | Runs an operation and closes the engine afterwards |

## BrowserEngineConfig

Settings for the browser and the browser context that the engine creates. Every field is
optional. An unset field takes its value from
[`DEFAULT_BROWSER_ENGINE_CONFIG`](#default_browser_engine_config).

```ts
interface BrowserEngineConfig {
  headless?: boolean;
  timeout?: number;
  viewport?: { width: number; height: number };
  userAgent?: string;
  locale?: string;
}
```

| Field | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `headless` | `boolean` | No | `true` | Passed to `chromium.launch`. `false` opens a visible window. |
| `timeout` | `number` | No | `30000` | Milliseconds. Passed to `chromium.launch`, and the default timeout of `waitForSelector`. |
| `viewport` | `{ width: number; height: number }` | No | `{ width: 1920, height: 1080 }` | Passed to `browser.newContext`. |
| `userAgent` | `string` | No | `'Mozilla/5.0 (compatible; Spider/1.0)'` | Passed to `browser.newContext`. |
| `locale` | `string` | No | `'en-GB'` | Passed to `browser.newContext`. |

The engine merges the supplied object over the defaults with a shallow spread. A supplied
`viewport` replaces the default `viewport` as a whole.

## DEFAULT_BROWSER_ENGINE_CONFIG

The configuration used for every field that the caller does not set.

<!-- snippet-check: context
{
  "before": [
    "import { BrowserEngineConfig } from '@jambudipa/spider'"
  ]
}
-->
```ts
const DEFAULT_BROWSER_ENGINE_CONFIG: Required<BrowserEngineConfig> = {
  headless: true,
  timeout: 30000,
  viewport: { width: 1920, height: 1080 },
  userAgent: 'Mozilla/5.0 (compatible; Spider/1.0)',
  locale: 'en-GB'
};
```

```ts
import { BrowserEngineWithConfig, DEFAULT_BROWSER_ENGINE_CONFIG } from '@jambudipa/spider';

const layer = BrowserEngineWithConfig({
  timeout: DEFAULT_BROWSER_ENGINE_CONFIG.timeout * 2,
});
```

## PageElement

Describes a page element identified by a CSS selector. No operation of
`BrowserEngineServiceInterface` returns or accepts this type. It is exported for callers
that record elements they read through `evaluate`.

```ts
interface PageElement {
  selector: string;
  text?: string;
  attributes?: Record<string, string>;
}
```

| Field | Type | Required | Contract |
| --- | --- | --- | --- |
| `selector` | `string` | Yes | The CSS selector that identified the element. |
| `text` | `string` | No | The element text, when the caller read it. |
| `attributes` | `Record<string, string>` | No | The attributes the caller chose to keep. |

## BrowserEngineServiceInterface

The operations of the engine. The engine keeps one browser, one context, and one current
page. Page operations act on the current page.

<!-- snippet-check: context
{
  "before": [
    "import { BrowserError, PageError } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "import type { Page } from 'playwright'"
  ]
}
-->
```ts
interface BrowserEngineServiceInterface {
  launch: () => Effect.Effect<void, BrowserError>;
  createPage: () => Effect.Effect<Page, BrowserError>;
  navigateTo: (url: string) => Effect.Effect<void, PageError>;
  waitForSelector: (selector: string, timeout?: number) => Effect.Effect<void, PageError>;
  click: (selector: string) => Effect.Effect<void, PageError>;
  fill: (selector: string, value: string) => Effect.Effect<void, PageError>;
  scroll: (distance: number) => Effect.Effect<void, PageError>;
  evaluate: <T>(script: string | (() => T)) => Effect.Effect<T, PageError>;
  getHTML: () => Effect.Effect<string, PageError>;
  screenshot: (path?: string) => Effect.Effect<Buffer, PageError>;
  closePage: () => Effect.Effect<void>;
  close: () => Effect.Effect<void>;
}
```

`Page` is the Playwright `Page` type. `BrowserError` and `PageError` are documented in
[Errors](./errors.md).

| Operation | Behaviour | Failure |
| --- | --- | --- |
| `launch()` | Launches Chromium when no browser exists. Reuses the existing browser otherwise. | `BrowserError` with `operation: 'launch'` |
| `createPage()` | Launches the browser and creates the context when they do not exist. Opens a new page and makes it the current page. An earlier current page stays open. | `BrowserError` with `operation` `'launch'`, `'newContext'`, or `'newPage'` |
| `navigateTo(url)` | Calls `page.goto(url)` with `waitUntil: 'networkidle'`. | `PageError` with `operation: 'navigate'` |
| `waitForSelector(selector, timeout?)` | Waits for `selector`. `timeout` defaults to the configured `timeout`. | `PageError` with `operation: 'waitForSelector'` |
| `click(selector)` | Clicks the element that matches `selector`. | `PageError` with `operation: 'click'` |
| `fill(selector, value)` | Fills the field that matches `selector` with `value`. | `PageError` with `operation: 'fill'` |
| `scroll(distance)` | Runs `window.scrollBy(0, distance)` in the page. A failure of the script is ignored. | `PageError` only when no current page exists |
| `evaluate(script)` | Runs `script` in the page and returns its result. | `PageError` with `operation: 'evaluate'` |
| `getHTML()` | Returns the serialised HTML of the current page. | `PageError` with `operation: 'getHTML'` |
| `screenshot(path?)` | Takes a full-page screenshot. Writes it to `path` when given. Returns the image bytes. | `PageError` with `operation: 'screenshot'` |
| `closePage()` | Closes the current page, if any, and clears it. Ignores close failures. | Never fails |
| `close()` | Closes the current page, the context, and the browser, then clears all three. Ignores close failures. | Never fails |

Every page operation fails with `PageError` whose `url` is `'unknown'` and whose
`operation` is `'getCurrentPage'` when no current page exists. Call `createPage` first.

The engine writes log records through the Effect logger: info level for launch, page
creation, page close, screenshot, and engine close; debug level for navigation, clicks,
fills, and scrolls.

## makeBrowserEngine

Builds an engine bound to `config`. The browser does not start until `launch` or
`createPage` runs.

<!-- snippet-check: context
{
  "before": [
    "import { BrowserEngineConfig, BrowserEngineServiceInterface } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const makeBrowserEngine: (
  config?: BrowserEngineConfig
) => Effect.Effect<BrowserEngineServiceInterface>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `config` | `BrowserEngineConfig` | No | `{}` | Merged over `DEFAULT_BROWSER_ENGINE_CONFIG`. |

**Returns:** an Effect that succeeds with a new engine. Each run builds an engine with its
own browser, context, and page state.

**Failures:** none.

**Requirements:** none.

```ts
import { makeBrowserEngine } from '@jambudipa/spider';
import { Effect } from 'effect';

const program = Effect.gen(function* () {
  const engine = yield* makeBrowserEngine({ headless: false });
  yield* engine.createPage();
  yield* engine.navigateTo('https://example.com');
  const html = yield* engine.getHTML();
  yield* engine.close();
  return html.length;
});
```

## BrowserEngineService

The Effect service key for the engine. Its identifier is `'@jambudipa.io/BrowserEngine'`.
Its `make` effect is `makeBrowserEngine()` with the default configuration.

<!-- snippet-check: skip signature shorthand: abbreviated Context.Service header without the service key -->
```ts
class BrowserEngineService extends Context.Service<
  BrowserEngineService,
  BrowserEngineServiceInterface
>() {
  static readonly layer: Layer.Layer<BrowserEngineService>;
}
```

| Member | Contract |
| --- | --- |
| `BrowserEngineService.layer` | Provides an engine with the default configuration. The layer registers no finaliser, so it does not close the browser when the layer scope ends. |

```ts
import { BrowserEngineLive, BrowserEngineService } from '@jambudipa/spider';
import { Effect } from 'effect';

const program = Effect.gen(function* () {
  const engine = yield* BrowserEngineService;
  yield* engine.launch();
  yield* engine.close();
}).pipe(Effect.provide(BrowserEngineLive));
```

## BrowserEngineLive

The default layer. It is the same value as `BrowserEngineService.layer`.

<!-- snippet-check: context
{
  "before": [
    "import { BrowserEngineService } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const BrowserEngineLive: Layer.Layer<BrowserEngineService>
```

## BrowserEngineWithConfig

Returns a layer that provides an engine built with `config`.

<!-- snippet-check: context
{
  "before": [
    "import { BrowserEngineConfig, BrowserEngineService } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const BrowserEngineWithConfig: (
  config: BrowserEngineConfig
) => Layer.Layer<BrowserEngineService>
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `config` | `BrowserEngineConfig` | Yes | — | Merged over `DEFAULT_BROWSER_ENGINE_CONFIG`. |

**Returns:** a layer with no requirements and no error. Like the default layer, it registers
no finaliser.

```ts
import { BrowserEngineWithConfig } from '@jambudipa/spider';

const headedBrowser = BrowserEngineWithConfig({
  headless: false,
  viewport: { width: 1280, height: 800 },
  locale: 'fr-FR',
});
```

## withBrowser

Runs `operation` with the engine from `BrowserEngineService` and calls `close()` on the
engine when the operation ends. The release runs on success, on failure, and on
interruption.

<!-- snippet-check: context
{
  "before": [
    "import { BrowserEngineService, BrowserEngineServiceInterface } from '@jambudipa/spider'",
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const withBrowser: <A, E, R>(
  operation: (engine: BrowserEngineServiceInterface) => Effect.Effect<A, E, R>
) => Effect.Effect<A, E, R | BrowserEngineService>
```

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `operation` | `(engine: BrowserEngineServiceInterface) => Effect.Effect<A, E, R>` | Yes | The work to run with the engine. |

**Returns:** the result of `operation`.

**Failures:** the failures of `operation`. `close()` never fails.

**Requirements:** `BrowserEngineService`, plus the requirements of `operation`.

```ts
import { BrowserEngineWithConfig, withBrowser } from '@jambudipa/spider';
import { Effect } from 'effect';

const title = withBrowser((engine) =>
  Effect.gen(function* () {
    yield* engine.createPage();
    yield* engine.navigateTo('https://example.com');
    return yield* engine.evaluate(() => document.title);
  })
).pipe(Effect.provide(BrowserEngineWithConfig({ timeout: 15000 })));
```

## Related pages

- [Interaction discovery](./interaction-discovery.md) drives controls on a Playwright page.
- [Session validation](./session-validation.md) compares two Playwright pages.
- [Errors](./errors.md) documents `BrowserError` and `PageError`.
- [Web scraping engine](./web-scraping-engine.md) covers the HTTP-based scraping engine.
