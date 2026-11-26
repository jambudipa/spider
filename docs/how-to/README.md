---
title: How-to guides
doc-type: index
---

# How-to guides

Task-oriented recipes for readers who already know the basics. Each guide names one goal
and stops when it is met. For exact signatures, follow the links into the
[reference](../reference/README.md).

## Crawl and extract

- [How to extract structured data from pages](data-extraction.md) — CSS selector maps, link
  extraction, and parsing `pageData.html` yourself.
- [How to crawl pages behind a login](authentication.md) — log in once and send the session
  cookie with every crawl fetch.
- [How to validate a signed-in session](validate-a-session.md) — prove a session is signed in
  by comparing a signed-in and an anonymous page.
- [How to discover requests that only an interaction reveals](discover-interaction-revealed-requests.md)
  — drive in-place controls and record the requests they cause.

## Control the crawl

- [How to handle robots.txt](handle-robots-txt.md) — react to refusals and crawl an origin
  you control.
- [How to stop a crawl early](stop-a-crawl-early.md) — interrupt mode and an external stop
  signal.
- [How to retry failed fetches and domains](retry-failed-domains.md) — `fetchRetry` and
  `domainRetry`.
- [How to bound the result channel (backpressure)](backpressure.md) — keep memory flat when
  the sink is slow.
- [How to save and resume crawl progress](resumable-operations.md) — persist state and skip
  finished sites after a restart.

## Integrate and operate

- [How to use a custom HTTP adapter](use-a-custom-http-adapter.md) — swap the fetcher for
  every request or per host.
- [How to observe crawl events and logs](observe-crawl-events-and-logs.md) — subscribe to
  typed events and route Effect logs.
- [How to tune worker health detection](tune-worker-health.md) — set staleness thresholds for
  slow adapters.
