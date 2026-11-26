---
title: About the retry layers
doc-type: explanation
sources: [src/lib/Config/SpiderConfig.service.ts, src/lib/Spider/Spider.service.ts, src/lib/Spider/Spider.defaults.ts, src/lib/HttpAdapter/defaultUndiciAdapter.ts, src/lib/Scraper/Scraper.service.ts]
---

# About the retry layers

> **TL;DR:** The spider retries at two levels. `fetchRetry` retries one page within a
> pass; `domainRetry` runs a whole domain again in a later pass. The two loops
> answer different failures. Retry budgets set how long a worker can stay busy, so
> they also govern the stale-worker threshold and the cost of a graceful stop. The
> built-in adapter treats 5xx as a page, not a failure, so that a crawl sees what the
> server actually said.

## The question

A crawler meets failures at very different scales. A single request can time out
because one packet was lost. A whole host can refuse every connection for a minute
because its TLS terminator is cold, or because DNS is under pressure. One retry loop
cannot serve both well. This page explains why the spider has two loops, how they
interact with worker health and shutdown, and why the default adapter does not turn
5xx responses into errors.

## Two loops for two kinds of failure

**The fetch-level loop (`fetchRetry`)** wraps one page fetch. It retries the same URL
a few times with exponential backoff, inside the worker that owns the task. The
delays are short (one second, then two, then four), so the loop suits failures that
clear in seconds. It does not know about domains: it sees one URL and one error kind,
and it retries only the kinds you list.

**The domain-level loop (`domainRetry`)** wraps the whole crawl of a start URL. It runs
only after a pass ends, and only for a domain whose pass matched a predicate. The
default predicate is "every fetch failed, and at most one page was attempted". The
pause between passes is long (a minute by default), so the loop suits failures that
clear in tens of seconds and that would exhaust any fetch-level budget.

The two loops exist because one loop with a larger budget fails both ways. A
fetch-level budget large enough to survive a one-minute outage holds a worker on one
URL for that minute, during every outage, on every URL. It also fills the result
stream with long tails. A domain-level loop with short pauses would only repeat the
same failure. Split apart, each loop keeps a budget that fits its failure: short and
frequent at the page, long and rare at the domain.

The predicate is conjunctive for a reason. `pagesAttempted` separates a start URL that
never answered (probably transient) from a domain that served some pages and then
failed (probably structural: a block, a broken section, a login wall). A second pass
helps the first case. In the second case it repeats work and puts more load on a
server that is already refusing.

Each pass has its own URL deduplicator and its own `maxPages` budget. A shared
deduplicator would remember the failed start URL and skip it, which would make the
retry pass empty. The passes still share the connection pool, the robots.txt cache,
the result channel and the event sink. A retry pass therefore reuses warm sockets and
robots rules, and consumers see one continuous stream with a `cycle` number on each
`DomainComplete` event.

## Retry budgets and worker health

Each worker records a heartbeat, and a monitor reports a worker as dead when its
heartbeat is older than `staleWorkerThresholdMs`. In the default `'per-iteration'`
mode, the heartbeat refreshes once per task. A whole fetch-level retry chain
therefore runs between two heartbeats, and the threshold must exceed the worst case
of that chain:

```text
maxAttempts × per-attempt time + sum of the backoff delays
```

This is why the default threshold is 300 s. The default policy (3 attempts, 1 s base
backoff) stays well inside it with the built-in adapter. A slow adapter changes the
arithmetic. A TLS-impersonating client or a sidecar can take a minute per attempt,
and five such attempts outlast 300 s even though the worker is healthy.

There are two ways to restore the margin. You can raise the threshold. That is simple,
but a truly stuck worker then goes unnoticed for longer. You can instead switch to
`'per-attempt'` heartbeats, which refresh at each retry decision. The threshold then
has to cover only one attempt and one delay, so it can stay tight. The cost is log
volume, as each heartbeat writes a debug record. The spider keeps `'per-iteration'`
as the default because it matches earlier behaviour and is quiet, and offers
`'per-attempt'` for adapters that need it.

A dead-worker report is a diagnosis, not an action. The monitor logs a warning and
stops tracking the worker; it does not kill or restart it. A false positive is
therefore noise rather than lost work, but noise that hides a real stall is still a
cost.

## Why the built-in adapter returns 5xx as a success

`defaultUndiciAdapter` returns every HTTP status, 4xx and 5xx included, as a response.
Only transport failures (timeout, DNS, refused connection) become errors. As a
result, the `http_5xx` and `http_429` keys in the default `fetchRetry.retryOn` match
nothing until an adapter fails with those kinds.

This is deliberate, and it rests on three points:

- **A status is information.** A 503 page, a 404, or a 451 tells the consumer
  something about the site. Turning it into an error throws away the body and the
  headers that explain it. With the built-in adapter, the consumer receives the page
  data and decides.
- **Compatibility.** Before the adapter slot existed, the spider parsed these
  responses into page data. The built-in adapter keeps that behaviour exactly, so
  plugging in the adapter layer changed nothing for existing crawls.
- **Retrying a 5xx is a policy, not a fact.** Some 5xx responses are transient; others
  are permanent. A 429 may carry a `Retry-After` that a fixed backoff ignores. The
  spider leaves that judgement to the adapter, which can fail with `http_5xx` or
  `http_429` and so opt into the retry loop.

The trade-off is that the default configuration looks as if it retries 5xx and does
not. The retry keys are there so that an adapter which reports those kinds works with
no other change.

## Graceful drain or prompt interrupt

When a stop condition fires, the spider can do one of two things.

**Drain** (the default) lets every in-flight task finish, retries included. Nothing
is cut off half-way: every started fetch ends in a page or in an error result. The
cost is time. With a five-attempt policy and a slow host, one stuck URL can keep a
domain open for minutes after it has reached `maxPages`.

**Interrupt** cancels the in-flight fetches and gives the workers a grace period to
exit. The crawl ends promptly, and an external signal can end it on demand. The cost
is completeness: interrupted fetches produce no result. The adapter must be
cancellable for the interrupt to release sockets, which is why the adapter contract
requires it. A domain that does not exit within the grace period is completed by the
spider and marked `interrupt_grace_exceeded`, so a misbehaving adapter cannot hold
the crawl open.

The two modes reflect the two budgets above. The larger the fetch-level retry budget,
the longer a drain takes, and the more an interrupt saves. A crawl with a short retry
policy loses little by draining. A crawl with a long policy, or with an adapter that
can hang, needs interrupt mode to stop on time.

## Consequences for you

- Size `fetchRetry` for failures that clear in seconds, and `domainRetry` for failures
  that clear in a minute. Do not grow one to do the other's job.
- Whenever you raise `maxAttempts` or slow the adapter, check the stale-worker
  threshold, or move to per-attempt heartbeats.
- If you want 5xx or 429 retried, use an adapter that fails with those kinds.
- If a long retry budget makes stops slow, use interrupt mode.

## Related

- [How to retry failed fetches and domains](../how-to/retry-failed-domains.md)
- [How to tune worker health detection](../how-to/tune-worker-health.md)
- [How to use a custom HTTP adapter](../how-to/use-a-custom-http-adapter.md)
- [How to stop a crawl early](../how-to/stop-a-crawl-early.md)
- [Configuration reference](../reference/configuration.md)
- [Architecture](architecture.md)
