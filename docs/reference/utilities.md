---
title: Effect utilities
doc-type: reference
sources: [src/lib/utils/effect-migration.ts]
---

# Effect utilities

> **TL;DR:** Five small helpers bridge nullable values, Promises, and JSON strings into Effect
> values with a caller-chosen error type. `safeJsonParse`, `toOption`, `fromPromise`, and
> `cleanupResources` return an `Effect`; `matchOption` returns a plain value. None of them needs a
> service in its context.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | `safeJsonParse`, `toOption`, `fromPromise`, `cleanupResources`, `matchOption` |

## Summary

| Export | Kind | Returns |
| --- | --- | --- |
| [`safeJsonParse`](#safejsonparse) | function | `Effect<unknown, E>` |
| [`toOption`](#tooption) | function | `Effect<Option<T>>` |
| [`fromPromise`](#frompromise) | function | `Effect<A, E>` |
| [`cleanupResources`](#cleanupresources) | function | `Effect<Result<void, E>[]>` |
| [`matchOption`](#matchoption) | function | `B` |

## safeJsonParse

Parses a JSON string with Effect `Schema` and maps a parse failure through `onError`.

<!-- snippet-check: context
{
  "before": [
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const safeJsonParse: <E>(
  data: string,
  onError: (error: unknown) => E
) => Effect.Effect<unknown, E, never>;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `data` | `string` | Yes | — | The JSON text. |
| `onError` | `(error: unknown) => E` | Yes | — | Maps the Schema decoding failure to the caller's error. |

**Returns:** the parsed value as `unknown`. The value is not validated against a shape; decode it
further to type it.

**Failures:** `E`, when `data` is not valid JSON.

```ts
import { safeJsonParse } from '@jambudipa/spider';

const parsed = safeJsonParse('{"pages":3}', (error) => ({ _tag: 'BadJson' as const, error }));
```

## toOption

Wraps a nullable value in an `Option`. When `logContext` is given and the value is `null` or
`undefined`, it also writes a debug log record.

<!-- snippet-check: context
{
  "before": [
    "import { Effect, Option } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const toOption: <T>(
  value: T | null | undefined,
  logContext?: string
) => Effect.Effect<Option.Option<T>>;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `value` | `T \| null \| undefined` | Yes | — | The value to wrap. |
| `logContext` | `string` | No | — | When present and `value` is absent, logs `[Migration] Null value encountered: <logContext>` at debug level. |

**Returns:** an `Effect` that succeeds with `Option.some(value)` or `Option.none()`, in every
case. It never fails.

```ts
import { toOption } from '@jambudipa/spider';

const maybeTitle = toOption<string>(null, 'page title');
```

## fromPromise

Runs a Promise-returning thunk as an Effect and maps a rejection through `onError`. It is a thin
wrapper over `Effect.tryPromise`.

<!-- snippet-check: context
{
  "before": [
    "import { Effect } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const fromPromise: <A, E>(
  promise: () => Promise<A>,
  onError: (error: unknown) => E
) => Effect.Effect<A, E, never>;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `promise` | `() => Promise<A>` | Yes | — | Called when the Effect runs, not when `fromPromise` is called. |
| `onError` | `(error: unknown) => E` | Yes | — | Maps the rejection reason or a thrown error. |

**Returns:** the resolved value `A`.

**Failures:** `E`, when the Promise rejects or the thunk throws.

```ts
import { fromPromise } from '@jambudipa/spider';

const body = fromPromise(
  () => fetch('https://example.com').then((response) => response.text()),
  (error) => ({ _tag: 'FetchFailed' as const, error })
);
```

## cleanupResources

Runs every cleanup function and collects each outcome as a `Result`. A failed cleanup does not
stop the others. No `concurrency` option is set, so the cleanups run one after another in array
order.

<!-- snippet-check: context
{
  "before": [
    "import { Effect, Result } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const cleanupResources: <E>(
  resources: Array<{
    id: string;
    cleanup: () => Promise<void>;
    onError: (id: string, error: unknown) => E;
  }>
) => Effect.Effect<Result.Result<void, E>[], never, never>;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `resources[].id` | `string` | Yes | — | Passed to `onError` to identify the resource. |
| `resources[].cleanup` | `() => Promise<void>` | Yes | — | The cleanup to run. |
| `resources[].onError` | `(id: string, error: unknown) => E` | Yes | — | Maps a rejected cleanup to the caller's error. |

**Returns:** one `Result` per resource, in input order: `Success` with `void`, or `Failure` with
`E`.

**Failures:** none; the Effect always succeeds.

```ts
import { Effect } from 'effect';
import { cleanupResources } from '@jambudipa/spider';

const failedCount = cleanupResources([
  { id: 'context-1', cleanup: async () => {}, onError: (id, error) => ({ id, error }) },
  {
    id: 'context-2',
    cleanup: async () => {
      throw new Error('busy');
    },
    onError: (id, error) => ({ id, error }),
  },
]).pipe(Effect.map((results) => results.filter((result) => result._tag === 'Failure').length));
```

## matchOption

Folds an `Option` into one value. It calls `Option.match` with the two handlers.

<!-- snippet-check: context
{
  "before": [
    "import { Option } from 'effect'",
    "declare namespace __Signature {"
  ],
  "after": [
    "}"
  ]
}
-->
```ts
const matchOption: <A, B>(
  option: Option.Option<A>,
  onNone: () => B,
  onSome: (value: A) => B
) => B;
```

| Parameter | Type | Required | Default | Contract |
| --- | --- | --- | --- | --- |
| `option` | `Option.Option<A>` | Yes | — | The value to fold. |
| `onNone` | `() => B` | Yes | — | Called when `option` is `None`. |
| `onSome` | `(value: A) => B` | Yes | — | Called with the contained value when `option` is `Some`. |

**Returns:** the handler's result, synchronously.

```ts
import { Option } from 'effect';
import { matchOption } from '@jambudipa/spider';

const label: string = matchOption(
  Option.some('Example Domain'),
  () => '(untitled)',
  (title) => title.toUpperCase()
);
```

## Related

- [Package entry point](api-reference.md)
- [Errors](errors.md)
- [URL deduplication](url-deduplication.md)
