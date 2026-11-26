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
| 1 | High | `src/lib/Spider/Spider.service.ts:2485–2660` (`resume`) | Ignores its `stateKey` and `persistence` arguments, reads the in-memory `SpiderSchedulerService` state instead, and looks for a `pendingUrls` field that `SpiderState` does not have (it has `pendingRequests`). Always returns `urlsProcessed: 0`. | `spider.resume` never crawls anything. |
| 2 | High | `src/lib/Spider/Spider.service.ts` (`crawl`); `src/lib/Config/SpiderConfig.service.ts` (`enableResumability`) | `crawl` never writes resumability state. `enableResumability` only gates `resume`. | Turning resumability on saves nothing; the application must save snapshots itself. |
| 3 | High | `src/lib/Resumability/backends/FileStorageBackend.ts:166` (`loadState`), `:522` (`listSessions`) | Saved state does not decode: the `Date` fields have no JSON codec, so `loadState` fails with `PersistenceError` and `listSessions` always returns `[]`. | `FileStorageBackend` cannot read back what it wrote. |

### Crawl behaviour

| # | Severity | Location | Behaviour | Consequence |
| --- | --- | --- | --- | --- |
| 4 | High | `src/lib/Spider/Spider.service.ts:2163`, `:1733` | `extractData` is attached to the start-URL tasks only; child tasks created from discovered links do not inherit it. | Data extraction runs on start pages only. |
| 5 | High | `src/lib/Spider/Spider.service.ts`; `src/lib/Middleware/SpiderMiddleware.ts` | `SpiderService` never runs `MiddlewareManager`, and `makeSpiderConfig` has no `middleware` option. | The middleware system has no effect on a crawl; callers must run the pipeline themselves. |
| 6 | Medium | `src/lib/Robots/Robots.service.ts:410`, `:446` | `checkUrl` calls `parseRobotsTxt` without a user agent, so only the `User-agent: *` group is read. | A `robots.txt` group written for the spider's own user agent is ignored — both its extra `Disallow`s and its `Allow`s. |
| 7 | Medium | `src/lib/Spider/Spider.service.ts:2382` | `Fiber.join(f).pipe(Effect.catchCause(() => Effect.void))` discards a worker's whole cause. Since Effect 4.0, `Effect.retry` does not retry a cause that mixes a typed fetch failure with a defect, and `Effect.catch` does not map it to a `CrawlResultError`. | A defect inside an `HttpAdapter` (for example in a finalizer) ends the worker with no result, event or log. Pure defects behaved like this on `rc.112` too. **Needs a decision:** map such causes to `CrawlResultError` with `kind: 'other'`? |
| 8 | Medium | `src/lib/Scheduler/SpiderScheduler.service.ts:431–434` | `SpiderSchedulerService.layer` is built with `Layer.provide(SpiderConfig.layer)`, the default config. | A caller's `SpiderConfig` (URL normalisation settings) does not reach the scheduler. |
| 9 | Low | `src/lib/Spider/Spider.service.ts:1922–1923`, `:2045`, `:2414` | `maxDepth` and `maxPages` are tested for truthiness. | `0` means unlimited, not "start URLs only" or "no pages". |
| 10 | Low | `src/lib/Scheduler/SpiderScheduler.service.ts` | The live queue is FIFO; `PriorityRequest.priority` is used only to sort a restored queue. | Priorities set on enqueue have no effect. |
| 11 | Low | `src/lib/Spider/Spider.service.ts:883` | `crawl` resolves to `{ completed: true }` only. | No statistics from the call; read `SpiderCompleteEvent` instead. |

### Events

| # | Severity | Location | Behaviour | Consequence |
| --- | --- | --- | --- | --- |
| 12 | Medium | `src/lib/Logging/SpiderEventSink.ts` (`SpiderErrorEvent`) | Declared in the `SpiderEvent` union, but nothing constructs it. | A sink that waits for `SpiderError` never sees one. |
| 13 | Medium | `src/lib/Spider/Spider.service.ts:1901`, `:2057` | When `maxPages` stops a domain, the last page emits `PageScrapedEvent` twice. | Counting `PageScraped` events over-counts by one per capped domain. |
| 14 | Low | `src/lib/Spider/Spider.service.ts:505` | `SpiderStoppedEvent.totalPages` is hard-coded to `0`. | The stop event reports no pages. |
| 15 | Low | `src/lib/Spider/Spider.service.ts:2111` | `DomainComplete.pagesScraped` and `SpiderComplete.details.totalPages` count every URL accepted for crawling, including URLs that `robots.txt` then refused. | Totals exceed the pages actually fetched. |

### Configuration that is stored but never read

| # | Severity | Location | Option | Note |
| --- | --- | --- | --- | --- |
| 16 | Low | `src/lib/Config/SpiderConfig.service.ts` | `followRedirects`, `respectNoFollow`, `maxConcurrentRequests`, `maxRequestsPerSecondPerDomain` (and their accessors) | Accepted and validated, but nothing outside `SpiderConfig` reads them. |
| 17 | Low | `src/lib/Spider/Spider.service.ts:257`, `:259` | `useEnhancedExtraction`, `replaceBasicExtraction` | The crawl always extracts links with `linkExtractorConfig`. |
| 18 | Low | `src/lib/Spider/Spider.defaults.ts:48`, `:51` | `FETCH_TIMEOUT` (45 s), `FETCH_RETRY_COUNT` (2) | The fetch uses 30 s plus a 10 s body read, and `fetchRetry.maxAttempts` (3). |
| 19 | Low | `src/lib/Middleware/SpiderMiddleware.ts` (`RateLimitMiddleware.create`) | `maxConcurrentRequests` | Only the per-domain per-second limit and the optional delay apply. |
| 20 | Low | `src/lib/Config/SpiderConfig.service.ts:1522` (`getSkipFileExtensions`) | — | Returns the legacy `skipFileExtensions` list or `[]`, not the list the filter applies. |

### Middleware and facade types

| # | Severity | Location | Behaviour | Consequence |
| --- | --- | --- | --- | --- |
| 21 | Medium | `src/lib/Middleware/SpiderMiddleware.ts:161` (`MiddlewareManager.processException`) | Each hook's result replaces the previous one, so the first-listed middleware with the hook decides. | A recovery returned by a later middleware is lost. |
| 22 | Low | `src/lib/api-facades.ts:232` | `IMiddlewareManager.processException` is typed `SpiderResponse \| null`; the implementation returns an `Option`. | The facade type does not match the service. |
| 23 | Low | `src/lib/api-facades.ts:68` | `ISpider.getVisitedUrls` is declared, but `SpiderService` has no such method; `ISpider.crawl` is typed with a `totalPages` the service does not return. | Code written against the facade does not run against the service. |

### Surprising but arguably correct

| # | Location | Behaviour |
| --- | --- | --- |
| 24 | `SpiderService.layer` composition | A `Logger.layer` placed inside `SpiderService.layer`'s `Layer.provide` does not reach crawl logs; it must be provided at the outermost `Effect.provide`. |
| 25 | `src/lib/Resumability/backends/PostgresStorageBackend.ts:614` | The row type declares `created_at` as `string`; the default `pg` driver returns a `Date`. Since Effect 4.1 a zoneless timestamp string would parse as UTC, which matches how the backend writes it. |

## Fixed on `effect-4.1.6`

| Location | Defect | Commit |
| --- | --- | --- |
| `src/lib/SessionValidation/SessionValidation.service.ts` (`readMarker`) | A rejected Playwright probe (for example an unparseable selector) became a defect that `orElseSucceed` could not catch, so `validate` died instead of reporting the marker as unseen. Regression test added. | `4f20b56` |
| `src/lib/utils/url-deduplication.ts` (`deduplicateUrls`) | Returned kept URLs in `HashMap` hash order, not input order, so the caller's start-URL priority did not decide which domains started first. Regression test added. | `526cc74` |
| `src/lib/InteractionDiscovery/InteractionDiscovery.service.ts` | Settle and baseline waits used `Effect.promise(page.waitForTimeout)`, so a closed page became an untyped defect. Now `Effect.sleep`. | `05517f3` |
| Root `README.md`, `src/lib/LinkExtractor/README.md`, 44 JSDoc blocks | Examples and documentation that contradicted the code. | `0054af3`, `1046a9f`, `1622f73`–`f6ecf34` |

See also [`bugs/unbounded-result-channel.md`](bugs/unbounded-result-channel.md), the working
record of the earlier unbounded result channel defect.
