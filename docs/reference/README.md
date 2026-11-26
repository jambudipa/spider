---
title: Reference
doc-type: index
---

# Reference

Information-oriented pages that describe every public export of `@jambudipa/spider`, one
page per source module. Start with the [package entry point](api-reference.md): it lists all
233 exports and links each one to its page.

## Crawling

- [Spider service and crawl results](spider.md) — `SpiderService`, `CrawlResult`, start URLs,
  data extraction options, fetch errors.
- [Configuration](configuration.md) — `makeSpiderConfig`, `SpiderConfig` and every option.
- [Page data](page-data.md) — the `PageData` record for one fetched page.
- [Events](events.md) — `SpiderEventSink` and every event type.
- [Scraper service](scraper.md) — fetch and parse one URL.
- [Scheduler reference](scheduler.md) — the request queue and its state schemas.
- [URL deduplication](url-deduplication.md) — the deduplicator service and URL normalisation.
- [Robots reference](robots.md) — `RobotsService` and its verdicts.
- [Link extractor](link-extractor.md) — extract URLs from HTML.

## Fetching and sessions

- [HTTP adapter](http-adapter.md) — the pluggable fetcher contract and the default adapter.
- [HTTP client](http-client.md) — cookie jar, enhanced client, session store, token extractor.
- [State manager](state-manager.md) — tokens and simulated browser storage.
- [Web scraping engine](web-scraping-engine.md) — login and session workflows.
- [Session validation](session-validation.md) — prove a session is signed in.

## Browsers

- [Browser engine](browser-engine.md) — the Playwright Chromium service.
- [Interaction discovery](interaction-discovery.md) — sweep controls and record revealed
  requests.

## Persistence and operations

- [Resumability reference](resumability.md) — storage backends and persistence strategies.
- [Worker health](worker-health.md) — `WorkerHealthMonitor`.
- [Middleware reference](middleware.md) — the middleware pipeline and facade interfaces.

## Shared

- [Errors](errors.md) — the shared tagged error classes and guards.
- [Effect utilities](utilities.md) — small helpers for Options, Promises and JSON.
