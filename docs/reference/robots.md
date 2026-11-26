---
title: Robots reference
doc-type: reference
sources: [src/lib/Robots/Robots.service.ts]
---

# Robots reference

> **TL;DR:** `RobotsService` fetches `/robots.txt` once per origin, caches the outcome and returns a `RobotsCheck` verdict for each URL. Each verdict carries a `RobotsCheckReason` that separates "no rules published" from "rules unavailable". `SpiderService` uses this service for every URL unless `ignoreRobotsTxt` is `true`.

## Imports

| Import path | Exports or conditions |
| --- | --- |
| `@jambudipa/spider` | Value: `RobotsService` |
| `@jambudipa/spider` | Types: `RobotsCheck`, `RobotsCheckReason`, `RobotsRule`, `RobotsRules` |

## Summary

| Export | Kind | Purpose |
| --- | --- | --- |
| [`RobotsService`](#robotsservice) | Effect service | Checks a URL against the origin's `robots.txt`. |
| [`RobotsCheck`](#robotscheck) | Interface | The verdict for one URL. |
| [`RobotsCheckReason`](#robotscheckreason) | String union | Why the verdict holds. |
| [`RobotsRules`](#robotsrules) | Interface | The parsed rules for one user agent. |
| [`RobotsRule`](#robotsrule) | Interface | One `Allow` or `Disallow` rule. |

## RobotsService

An Effect service. Service key: `@jambudipa.io/RobotsService`. Each service instance has its own cache, keyed by origin (`protocol//host/`). A cached outcome stays for the lifetime of the instance.

<!-- snippet-check: skip signature shorthand: service shape written as a bare object type -->
```ts
class RobotsService {
  static readonly layer: Layer.Layer<RobotsService>;
}

// Service shape
{
  checkUrl(urlString: string, userAgent?: string): Effect.Effect<RobotsCheck>;
  getRules(domain: string, userAgent?: string): Effect.Effect<Option.Option<RobotsRules>>;
}
```

**Requirements:** `RobotsService.layer` has no requirements. `SpiderService.layer` includes its own `RobotsService.layer`.

### checkUrl

Returns the verdict for one URL. The effect never fails; every problem becomes a verdict.

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `urlString` | `string` | Yes | An absolute URL. |
| `userAgent` | `string` | No | The agent to check for. The groups that name its product token apply; when none does, the `*` group applies. Default `'*'`. The crawl passes its resolved user agent. |

The first check for an origin fetches `<origin>/robots.txt` with `globalThis.fetch`, without credentials, following redirects, with `accept: text/plain`.

| Fetch outcome | Verdict |
| --- | --- |
| `urlString` does not parse as a URL | `allowed: true`, `reason: 'no-rules-published'`. A warning is logged. |
| HTTP 404 or 410 | `allowed: true`, `reason: 'no-rules-published'`. |
| Another non-2xx status | `allowed: false`, `reason: 'robots-unavailable'`. |
| `content-length` above 524 288 bytes (512 KiB), or a body above that size | `allowed: false`, `reason: 'robots-unavailable'`. |
| Network or body-read failure | `allowed: false`, `reason: 'robots-unavailable'`. |
| HTTP 2xx with a body | The rules decide; see below. |

For an `unavailable` outcome, `unavailableCause` holds the cause and a warning is logged.

Rule matching:

- The parser reads the groups whose `User-agent` matches the product token of `userAgent`, case-insensitively, and merges them. When none matches, it reads the `*` groups. Consecutive `User-agent` lines form one group, and a `User-agent` line after a rule line starts a new group.
- `#` starts a comment. Directive names are case-insensitive.
- An empty `Disallow:` adds no rule.
- `Crawl-delay` is kept when it is a finite number of zero or more. The last valid value wins.
- A rule matches against the URL path plus its query string.
- In a pattern, `*` matches any run of characters and a trailing `$` anchors the end. Other characters match literally from the start of the path.
- The longest matching pattern wins. On equal length, `Allow` wins.

| Rule outcome | `allowed` | `reason` |
| --- | --- | --- |
| A matching `Allow` wins | `true` | `'allowed-by-rule'` |
| A matching `Disallow` wins | `false` | `'disallowed-by-rule'`, with `disallowRule` set |
| No rule matches, and the group has rules | `true` | `'allowed-by-rule'` |
| The group has no rules | `true` | `'no-rules-published'` |

For a 2xx outcome, `crawlDelay` is set when the group published one.

```ts
import { Effect } from 'effect';
import { RobotsService } from '@jambudipa/spider';

export const check = Effect.gen(function* () {
  const robots = yield* RobotsService;
  const verdict = yield* robots.checkUrl('https://example.com/admin?page=2');

  if (!verdict.allowed) {
    return verdict.reason === 'robots-unavailable'
      ? `unknown: ${verdict.unavailableCause}`
      : `disallowed by ${verdict.disallowRule}`;
  }
  if (verdict.crawlDelay !== undefined) {
    yield* Effect.sleep(`${verdict.crawlDelay} seconds`);
  }
  return 'allowed';
}).pipe(Effect.provide(RobotsService.layer));
```

### getRules

Returns the parsed rules for an origin from the cache. It does not fetch.

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `domain` | `string` | Yes | An origin URL such as `https://example.com`. A bare host name does not parse and gives `Option.none()`. |
| `userAgent` | `string` | No | The agent whose rules to return, as for `checkUrl`. Default `'*'`. |

**Returns:** `Option.some(rules)` when an earlier `checkUrl` for that origin got a 2xx body. `Option.none()` when the origin is not cached, or its outcome was 404, 410 or unavailable. The returned `userAgent` is the one passed in.

```ts
import { Effect, Option } from 'effect';
import { RobotsService } from '@jambudipa/spider';

export const inspect = Effect.gen(function* () {
  const robots = yield* RobotsService;
  yield* robots.checkUrl('https://example.com/');
  const rules = yield* robots.getRules('https://example.com');
  return Option.match(rules, {
    onNone: () => [],
    onSome: (r) => r.rules.map((rule) => `${rule.kind} ${rule.path}`),
  });
}).pipe(Effect.provide(RobotsService.layer));
```

## RobotsCheck

<!-- snippet-check: context
{
  "before": [
    "import { RobotsCheckReason } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface RobotsCheck {
  readonly allowed: boolean;
  readonly reason: RobotsCheckReason;
  readonly crawlDelay?: number;
  readonly disallowRule?: string;
  readonly unavailableCause?: string;
}
```

| Field | Type | Present when | Contract |
| --- | --- | --- | --- |
| `allowed` | `boolean` | Always | Whether the URL may be fetched. |
| `reason` | `RobotsCheckReason` | Always | Why `allowed` has its value. |
| `crawlDelay` | `number` | The origin published a valid `Crawl-delay` | Seconds. |
| `disallowRule` | `string` | `reason` is `'disallowed-by-rule'` | The winning `Disallow` pattern, as published. |
| `unavailableCause` | `string` | `reason` is `'robots-unavailable'` | A description of the failure, for example `robots.txt responded HTTP 503`. |

## RobotsCheckReason

```ts
type RobotsCheckReason =
  | 'no-rules-published'
  | 'allowed-by-rule'
  | 'disallowed-by-rule'
  | 'robots-unavailable';
```

| Value | `allowed` | Meaning |
| --- | --- | --- |
| `'no-rules-published'` | `true` | The origin answered 404 or 410, or the group that applies has no rules. Also used for a URL that does not parse. |
| `'allowed-by-rule'` | `true` | A rule permits the URL, or no rule matches in a group that has rules. |
| `'disallowed-by-rule'` | `false` | A `Disallow` rule wins. |
| `'robots-unavailable'` | `false` | The rules could not be established. |

`RobotsBlockedEvent` carries the same reason; see [Events](./events.md).

```ts
import type { RobotsCheckReason } from '@jambudipa/spider';

export const describe = (reason: RobotsCheckReason): string => {
  switch (reason) {
    case 'no-rules-published': return 'no restrictions declared';
    case 'allowed-by-rule': return 'permitted';
    case 'disallowed-by-rule': return 'forbidden';
    case 'robots-unavailable': return 'rules unknown, refused';
  }
};
```

## RobotsRules

<!-- snippet-check: context
{
  "before": [
    "import { RobotsRule } from '@jambudipa/spider'"
  ]
}
-->
```ts
interface RobotsRules {
  readonly rules: readonly RobotsRule[];
  readonly crawlDelay?: number;
  readonly userAgent: string;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `rules` | `readonly RobotsRule[]` | Every non-empty `Allow` and `Disallow` rule of the matching groups, in publication order. |
| `crawlDelay` | `number` | Seconds, when published. |
| `userAgent` | `string` | The user agent the rules were parsed for. |

## RobotsRule

```ts
interface RobotsRule {
  readonly kind: 'allow' | 'disallow';
  readonly path: string;
  readonly matches: (path: string) => boolean;
}
```

| Field | Type | Contract |
| --- | --- | --- |
| `kind` | `'allow' \| 'disallow'` | Whether the rule permits or forbids. |
| `path` | `string` | The pattern exactly as published. |
| `matches` | `(path: string) => boolean` | Internal compiled matcher for `path`. Pass a path plus query string. When the pattern cannot compile, it falls back to a prefix test. |

## Related pages

- [How to handle robots.txt](../how-to/handle-robots-txt.md)
- [Robots availability and permission](../explanation/robots-availability-and-permission.md)
- [Configuration](./configuration.md)
- [Events](./events.md)
