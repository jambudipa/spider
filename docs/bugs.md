# Known bugs

A register of defects found while documenting `@jambudipa/spider` and migrating it to
Effect 4.1.6 (2026-11-26, branch `effect-4.1.6`). The documentation describes the
current behaviour of each one; none of the open items below is fixed yet.

Sources: the documentation writers' findings in [`.decision-log.md`](.decision-log.md),
the full JSDoc accuracy sweep of `src/lib`, the Effect `rc.113`–`4.1.6` changelog audit,
and the refreshed lint gate. Line numbers are on `effect-4.1.6` at the time of writing.

Severity: **High** — a documented feature does not work. **Medium** — wrong results or
silent loss of information. **Low** — dead configuration, misleading types, or surprising
semantics.

## Open

### Resumability

| # | Severity | Location | Behaviour | Consequence |
| --- | --- | --- | --- | --- |

### Crawl behaviour

| # | Severity | Location | Behaviour | Consequence |
| --- | --- | --- | --- | --- |

### Events

| # | Severity | Location | Behaviour | Consequence |
| --- | --- | --- | --- | --- |

### Configuration that is stored but never read

| # | Severity | Location | Option | Note |
| --- | --- | --- | --- | --- |

### Middleware and facade types

| # | Severity | Location | Behaviour | Consequence |
| --- | --- | --- | --- | --- |

### Surprising but arguably correct

| # | Location | Behaviour |
| --- | --- | --- |

## Fixed

| Location | Defect | Commit |
| `SpiderService.layer` composition | #24: closed without a code change. A `Logger.layer` inside `SpiderService.layer`'s `Layer.provide` cannot reach crawl logs: in Effect v4 the logger is a fiber reference read when the crawl runs, not when the layer is built. Capturing it at build time would override a logger provided at the outermost `Effect.provide`, the documented pattern. A test now pins that pattern. | `main` |
| --- | --- | --- |
| `src/lib/Spider/Spider.service.ts`; `src/lib/Middleware/SpiderMiddleware.ts` | #5: `SpiderService` never ran `MiddlewareManager`, and `makeSpiderConfig` had no `middleware` option. The crawl now runs `SpiderConfig.middleware` around every fetch. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:2485–2660` (`resume`) | #1: `resume` ignored `stateKey` and `persistence`, read the scheduler, and looked for a `pendingUrls` field, so it never crawled. It now loads the state through `persistence` and crawls its `pendingRequests`. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts` (`crawl`); `src/lib/Config/SpiderConfig.service.ts` (`enableResumability`) | #2: `crawl` never wrote resumability state. A `saveState: { key, persistence }` option now saves the start URLs as pending and updates the state as each site finishes. Regression test added. | `main` |
| `src/lib/Resumability/backends/PostgresStorageBackend.ts` (`listSessions`) | #25: the row type declared `created_at` as `string`, but the `pg` driver returns a `Date`. It is now `Date \| string`; both forms decode. Covered by the Postgres round-trip test. | `main` |
| `src/lib/Resumability/backends/FileStorageBackend.ts:166` (`loadState`), `:522` (`listSessions`) | #3: Saved state did not decode: the JSON schemas had no codec for the `Date` fields, so `loadState` failed and `listSessions` returned `[]`. The schemas now use `Schema.toCodecJson`. Regression tests added. | `main` |
| `src/lib/Config/SpiderConfig.service.ts:1522` (`getSkipFileExtensions`) | #20: `getSkipFileExtensions` returned the legacy list or `[]`, not the list the filter applied. It now returns the applied list. Regression test added. | `main` |
| `src/lib/Config/SpiderConfig.service.ts` | #16: `followRedirects`, `respectNoFollow`, `maxConcurrentRequests` and `maxRequestsPerSecondPerDomain` were stored but never read. The first two now act on the crawl; the last two are removed. Regression tests added. | `main` |
| `src/lib/Middleware/SpiderMiddleware.ts` (`RateLimitMiddleware.create`) | #19: `RateLimitMiddleware.create` accepted a `maxConcurrentRequests` it never read; the field is removed. Compile-time regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:257`, `:259` | #17: `useEnhancedExtraction` and `replaceBasicExtraction` were never read; both are removed from `SpiderLinkExtractionOptions`. Compile-time regression test added. | `main` |
| `src/lib/Spider/Spider.defaults.ts:48`, `:51` | #18: `SPIDER_DEFAULTS.FETCH_TIMEOUT` and `FETCH_RETRY_COUNT` were never read; both are removed. Regression test added. | `main` |
| `src/lib/api-facades.ts:68` | #23: `ISpider` declared a `getVisitedUrls` that `SpiderService` lacks, and typed `crawl`'s error as `Error`. The facade now matches the service. Compile-time regression test added. | `main` |
| `src/lib/api-facades.ts:232` | #22: `IMiddlewareManager.processException` was typed `SpiderResponse | null`; it is now `Option<SpiderResponse>`, as the service returns. Compile-time regression test added. | `main` |
| `src/lib/Middleware/SpiderMiddleware.ts:161` (`MiddlewareManager.processException`) | #21: `MiddlewareManager.processException` let each hook's result replace the previous one, so a later recovery was lost. The chain now stops at the first recovery. Regression test added. | `main` |
| `src/lib/Scheduler/SpiderScheduler.service.ts` | #10: The live queue was FIFO; `priority` only sorted a restored queue. `dequeue` now returns the highest priority first, FIFO within a priority. Regression test added. | `main` |
| `src/lib/Scheduler/SpiderScheduler.service.ts:431–434` | #8: `SpiderSchedulerService.layer` built in the default `SpiderConfig.layer`, so a caller's config never reached the scheduler. The layer now requires `SpiderConfig`. Regression test added. | `main` |
| `src/lib/Robots/Robots.service.ts:410`, `:446` | #6: `checkUrl` parsed `robots.txt` without a user agent, so only the `*` group applied. It now applies the group for the spider's user agent, per RFC 9309. Regression tests added. | `main` |
| `src/lib/Logging/SpiderEventSink.ts` (`SpiderErrorEvent`) | #12: `SpiderErrorEvent` was declared but never constructed. The crawl now emits it when a worker fiber dies with a non-interrupt cause. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:2382` | #7: A cause that mixed a typed fetch failure with a defect, or a pure defect, ended the worker with no result. The fetch now maps it to `CrawlResultError` with `kind: 'other'`. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:883` | #11: `crawl` resolved to `{ completed: true }` only; it now also returns `totalDomains` and `totalPages`. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:505` | #14: `SpiderStoppedEvent.totalPages` was hard-coded to `0`. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:2111` | #15: `DomainComplete.pagesScraped` and `SpiderComplete.details.totalPages` counted every URL accepted for crawling, including URLs that robots.txt refused. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:1922–1923`, `:2045`, `:2414` | #9: `maxDepth` and `maxPages` were tested for truthiness, so `0` meant unlimited. `maxDepth: 0` now crawls the start URLs only; `maxPages` below 1 throws `ConfigError`. Regression tests added. | `main` |
| `src/lib/Spider/Spider.service.ts:2163`, `:1733` | #4: `extractData` reached the start-URL tasks only; child tasks did not inherit it. Regression test added. | `main` |
| `src/lib/Spider/Spider.service.ts:1901`, `:2057` | #13: The last page of a `maxPages`-capped domain emitted `PageScrapedEvent` twice. Regression test added. | `main` |
| `src/lib/SessionValidation/SessionValidation.service.ts` (`readMarker`) | A rejected Playwright probe (for example an unparseable selector) became a defect that `orElseSucceed` could not catch, so `validate` died instead of reporting the marker as unseen. Regression test added. | `4f20b56` |
| `src/lib/utils/url-deduplication.ts` (`deduplicateUrls`) | Returned kept URLs in `HashMap` hash order, not input order, so the caller's start-URL priority did not decide which domains started first. Regression test added. | `526cc74` |
| `src/lib/InteractionDiscovery/InteractionDiscovery.service.ts` | Settle and baseline waits used `Effect.promise(page.waitForTimeout)`, so a closed page became an untyped defect. Now `Effect.sleep`. | `05517f3` |
| Root `README.md`, `src/lib/LinkExtractor/README.md`, 44 JSDoc blocks | Examples and documentation that contradicted the code. | `0054af3`, `1046a9f`, `1622f73`–`f6ecf34` |

See also [`bugs/unbounded-result-channel.md`](bugs/unbounded-result-channel.md), the working
record of the earlier unbounded result channel defect.
