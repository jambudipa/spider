---
title: Why robots.txt availability is not permission
doc-type: explanation
sources: [src/lib/Robots/, src/lib/Logging/SpiderEventSink.ts]
---

# Why robots.txt availability is not permission

> **TL;DR:** A `/robots.txt` request has three outcomes, not two: the origin published rules,
> the origin said it has none, or the origin said nothing usable. Spider allows on a 404,
> obeys published rules, and refuses when it cannot read the file, because a failed read is
> not consent. It fetches the file without credentials because the file is a public
> declaration, and it resolves conflicting rules by longest match so the most specific rule
> wins.

## The question behind every fetch

Before the spider requests a URL, it asks what the origin declared about crawling it. The
declaration lives at `/robots.txt`, and the easy way to read it has only two outcomes: rules
were found, or rules were not found. The second outcome is then read as "everything is
allowed".

That collapses two very different situations. A server that answers `404 Not Found` has
answered: it has no file, so it sets no limits. A server that times out, refuses the
connection, or answers `503` has not answered at all. Reading both as "allowed" turns a broken
network path into permission to crawl.

## Three outcomes, kept apart

`RobotsService` sorts every fetch into one of three states:

- **Published.** A 2xx response with a body of 512 KiB or less. The rules are parsed and
  obeyed.
- **Absent.** A 404 or 410. The origin publishes no rules, and every URL is allowed with
  `reason: 'no-rules-published'`.
- **Unavailable.** Any other status, a transport failure, or a body over the size limit.
  Nothing is known, and every URL is refused with `reason: 'robots-unavailable'`.

Only 404 and 410 count as absence, because only those statuses say "this resource does not
exist". A `403` or a `401` says "you may not see this", and a `429` says "not now". None of
them says the origin has no rules, so none of them is treated as consent.

The size limit follows the same reasoning. The robots standard requires a crawler to parse at
least 500 KiB, and Spider parses up to 512 KiB. A larger body is not cut short and then
parsed, because the rules past the cut would be lost. A lost `Disallow` would turn a
restriction into an apparent permission. An oversized file is unavailable instead.

The outcome is cached per origin for the life of the service, whichever state it is.
Spider does not retry an unavailable file on every URL. A fresh spider instance fetches it
again.

## Why a failure refuses

Refusing on failure is "fail closed", and it has a cost. A brief outage on the robots
endpoint can stop a crawl that the origin would have welcomed. The opposite choice has a
worse cost: a crawler that fails open fetches pages the origin explicitly forbade, whenever
the network is flaky enough to hide the prohibition. The first error costs you pages. The
second costs the origin its stated wishes, and costs you its trust.

Refusing quietly would be its own failure, though. A refusal caused by a timeout looks, from
the outside, exactly like one caused by a rule. So every verdict carries a `reason`, and
`RobotsBlockedEvent` carries it too, with `unavailableCause` for the unavailable case. A
reader can then tell "the site said no" from "the site never answered" without reading the
logs. The second is a transport problem in a compliance refusal's clothes, and it needs a
transport fix.

For an origin you control and cannot make answer reliably, `ignoreRobotsTxt` exists. It
puts the decision with the one party who has the authority to make it: the owner.

## Why the file is fetched without credentials

A crawl often runs signed in, with cookies or tokens that open pages an anonymous visitor
cannot see. It would be easy to send those along with the `/robots.txt` request too.

Spider does not. `robots.txt` is a public declaration addressed to all crawlers. Asking for
it as a particular signed-in user asks a different question — "what does this server show
this account at that path?" — and an origin is free to answer that differently, or to return
a personalised page. The rules that matter are the ones the origin published to everyone.
So the request goes out through the platform `fetch` with `credentials: 'omit'`, separate
from the HTTP adapter and session that the crawl itself uses.

## Why the longest match wins

A real file often holds rules that overlap:

```text
User-agent: *
Disallow: /catalogue/
Allow: /catalogue/public/
```

Both rules match `/catalogue/public/item-1`. Taking the first rule in the file makes the
outcome depend on line order, which authors do not expect to matter. Taking "any
`Disallow` wins" makes `Allow` useless.

Spider applies the precedence the robots standard defines. The most specific rule — the
one with the longest pattern — decides, so `/catalogue/public/` beats `/catalogue/` and the
item is allowed. When an `Allow` and a `Disallow` pattern have the same length, `Allow` wins,
because the author wrote an explicit exception. An empty `Disallow:` adds no rule at all,
which is how the standard writes "allow everything".

Patterns support the two standard wildcards: `*` matches any run of characters, and a final
`$` anchors the pattern to the end of the path. Patterns are matched against the path plus
the query string, so a rule such as `Disallow: /*?sort=` can target query variants. Spider
reads the group that names its user agent's product token (`MyBot` for `MyBot/1.0`), and the
`User-agent: *` group only when no group names it. Consecutive `User-agent` lines form one group.

## What this means for you

- A `RobotsBlocked` event is not always the origin's decision. Read `reason` before you
  conclude you were disallowed.
- Make your own origins answer `/robots.txt` with a real file or a 404, never a 5xx, if you
  want them crawled.
- Expect `Allow` exceptions inside a disallowed directory to be honoured.

## Related

- [How to handle robots.txt](../how-to/handle-robots-txt.md)
- [Robots reference](../reference/robots.md)
- [Events reference](../reference/events.md)
- [Web scraping concepts](./web-scraping-concepts.md)
