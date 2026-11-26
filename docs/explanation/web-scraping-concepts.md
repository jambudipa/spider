---
title: About web scraping concepts
doc-type: explanation
sources: [src/lib/Spider/Spider.service.ts, src/lib/Config/SpiderConfig.service.ts, src/lib/Robots/Robots.service.ts, src/lib/PageData/PageData.ts, src/lib/HttpAdapter/, src/lib/BrowserEngine/BrowserEngine.service.ts, src/lib/InteractionDiscovery/InteractionDiscovery.service.ts, src/lib/SessionValidation/SessionValidation.service.ts, src/lib/HttpClient/, src/lib/utils/url-deduplication.ts]
---

# About web scraping concepts

> **TL;DR:** Web scraping has two halves: discovering pages (crawling) and pulling data out of them (extraction). Both happen on a network you do not control, against sites that may not want you, so a scraper must be polite, expect failure, and know the limits of what plain HTTP can see. This page explains those problems and the position Spider takes on each one.

This page is background for anyone new to scraping, or new to how Spider thinks about it. For the mechanics of the crawler itself, read [About Spider's architecture](architecture.md).

## Crawling and extraction are different jobs

*Crawling* is discovery: start from some URLs, fetch them, find links, and decide which links to fetch next. *Extraction* is reading: take one fetched page and turn it into the values you care about, such as a title, a price or a list of image URLs.

Spider's `crawl` does both, but it keeps them apart. Discovery is breadth-first from each start URL. `maxDepth` limits how many links away from the start a page may be, `maxPages` limits how many URLs one domain may claim, and a deduplicator makes sure each URL is visited once. Extraction gives you a `PageData` for every page: the URL, status code, headers, title, meta tags and the raw HTML. You can also pass an `extractData` map of CSS selectors to `crawl`, and Spider fills in `pageData.extractedData`; in the current release it does so for the start pages only, not for the pages that links lead to. For every other page, and for anything more specialised, such as XPath, regular expressions or embedded JSON, you parse `pageData.html` yourself.

The split matters because the two halves fail differently. A discovery bug sends the crawl to the wrong pages or to too many; an extraction bug fetches the right pages and reads them wrong. Keeping them separate lets you test extraction against a saved page without crawling anything. [How to extract data](../how-to/data-extraction.md) covers the extraction side.

## Deciding which URLs are the same

The web has many spellings for one page: `http` and `https`, with and without `www.`, with a trailing slash or a `#fragment`, with query parameters in a different order. A crawler that treats each spelling as a new page fetches the same content again and again, and on some sites it never finishes.

Spider normalises URLs before it compares them. The `domainEquivalence` setting decides how `www.`, subdomains and protocols compare, and the same rules decide which links stay on the start domain. The rules are a choice, not a fact. Some sites serve different content on `www.` and the bare domain, so the right setting depends on the site. The [URL deduplication reference](../reference/url-deduplication.md) lists the strategies.

## Politeness

A crawler can send requests far faster than a person. Without limits it can slow a small site down for its real users, or look like an attack. Politeness is the set of habits that prevent this.

### robots.txt

`robots.txt` is how a site publishes which paths automated clients should leave alone, and how long to wait between requests. Spider obeys it by default, and it applies `Crawl-delay` up to the cap that `maxRobotsCrawlDelayMs` sets.

The harder question is what to do when `robots.txt` cannot be read. Spider treats "the site has no rules" (a 404 or 410) differently from "the site did not answer" (a 5xx, a timeout, a connection failure). It allows the first and refuses the second. [Robots.txt: availability is not permission](robots-availability-and-permission.md) explains why.

### Pace and identity

Spider waits `requestDelayMs` before each request, in each worker, and uses `maxConcurrentWorkers` workers per domain. The real pace on one site is therefore set by both numbers together. The [architecture page](architecture.md) explains where the delay sits in the worker loop.

Spider sends a `User-Agent` on every request, by default `JambudipaSpider/1.0`. A user agent that names your crawler and gives a contact address lets a site operator tell you about a problem instead of blocking you.

## Expect the network to fail

Every request can fail: DNS can be slow, a TLS handshake can stall, a server can return 503 under load or 429 when you ask too often. Some failures are transient and worth retrying; some are permanent and are not.

Spider's answer has three parts:

- It classifies each failure into a small set of kinds, such as `timeout`, `dns`, `http_5xx` and `http_429`, so a policy can say which kinds to retry.
- It retries individual fetches with backoff (`fetchRetry`), and can rerun a whole domain whose start URL failed (`domainRetry`). [About the retry layers](retry-layers.md) explains why both exist.
- When a fetch still fails, it reports the failure as a result in the stream, next to the successful pages, instead of failing the crawl.

## What plain HTTP cannot see

An HTTP crawler sees the HTML that the server sends. Many modern sites send very little HTML and build the page in the browser with JavaScript. Their links, text and asset URLs appear only after scripts run, or only after someone clicks a tab or opens a gallery.

For those sites, Spider's HTTP crawl reports success and finds almost nothing. That is the most dangerous kind of failure, because nothing looks wrong. Spider has two tools for it, both separate from `crawl`:

- `BrowserEngineService` drives a real browser through Playwright, so scripts run and the rendered page can be read.
- `InteractionDiscoveryService` goes one step further: it operates declared controls on a page and records the requests that each control reveals. A sweep that reveals nothing is reported as a failure, not as an empty success. [About interaction-driven discovery](interaction-driven-discovery.md) explains that design.

## Sessions and signed-in content

Some content exists only for a signed-in user. Scraping it means holding a session: cookies, tokens, sometimes a CSRF value that must be read from one page and sent back with the next request.

The crawl loop keeps no cookie jar of its own. Session work lives in separate services: `CookieManager`, `SessionStore`, `TokenExtractor` and `EnhancedHttpClient` for HTTP sessions, and `StateManager` for tokens. You can also pass a custom HTTP adapter that adds the headers your session needs.

Proving that a session works is harder than it looks. On a client-rendered application, a signed-out request often gets the same page shell and a 200 status as a signed-in one, so "not redirected to the login page" proves nothing. `SessionValidationService` checks a session against evidence that you declare, such as a marker that only a signed-in page shows. [How to validate a session](../how-to/validate-a-session.md) shows how, and [How to handle authentication](../how-to/authentication.md) covers the rest.

## Anti-bot measures

Sites defend against scrapers in layers. They limit request rates, look for request patterns that are too regular, check browser fingerprints, and, at the network edge, check the fingerprint of the TLS handshake itself (JA3 or JA4). Node's built-in HTTP client has one fixed handshake, and some content delivery networks reject it before any HTTP is exchanged.

Spider does not try to defeat these measures for you. It gives you places to plug in your own choices: a `userAgentStrategy` that can be static, rotate through a pool, or be computed per URL, and an `httpAdapter` slot for a client that presents a different TLS handshake. Whether you should use them on a particular site is a question about that site's terms and your purpose, not a technical one. [How to use a custom HTTP adapter](../how-to/use-a-custom-http-adapter.md) shows the adapter contract.

## Memory and scale

A crawl of a large site can produce more HTML than a machine can hold. Spider streams each result to your sink as soon as it is ready, so a sink that writes each page somewhere and forgets it keeps memory flat.

There is one catch. Between the workers and the sink sits a channel, and by default it has no limit. If the sink is slower than the fetching, for example because it writes to a database, results pile up in that channel, each with its full HTML. Giving the channel a capacity makes the workers wait for the sink. [How to bound the result channel](../how-to/backpressure.md) explains how to choose a size.

Long crawls also get interrupted. [How to use resumable operations](../how-to/resumable-operations.md) shows how to save crawl state and continue later, and [How to stop a crawl early](../how-to/stop-a-crawl-early.md) shows how to end one on purpose without waiting for every retry.

## Law and ethics

Spider can tell you what a site's `robots.txt` says. It cannot tell you whether scraping a site is lawful or fair. The rules depend on where you are, what you collect and what you do with it: terms of service, copyright and database rights, and data-protection law when the data is about people. Those questions need an answer before the first request, and the answer may be that you should ask for an API or for permission instead.

The habits that keep a crawler polite also keep it defensible: obey `robots.txt`, identify yourself, go slowly, collect only what you need, and stop when an operator asks you to.

## Related

- [About Spider's architecture](architecture.md)
- [Robots.txt: availability is not permission](robots-availability-and-permission.md)
- [About interaction-driven discovery](interaction-driven-discovery.md)
- [About the retry layers](retry-layers.md)
- [Configuration reference](../reference/configuration.md)
