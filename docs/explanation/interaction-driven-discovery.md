---
title: Why interaction-driven discovery works the way it does
doc-type: explanation
sources: [src/lib/InteractionDiscovery/, src/lib/LinkExtractor/]
---

# Why interaction-driven discovery works the way it does

> **TL;DR:** A client-rendered application keeps its asset identities out of the markup until
> someone operates a control, so a crawler that reads the DOM finds nothing and reports
> success. `InteractionDiscoveryService` operates the page instead and records the network
> requests that follow. Its three rules — in-place controls only, unattributed requests stay
> unattributed, and no empty successes — all protect one thing: a result you can trust
> without checking it by hand.

## The problem: the markup is not the application

A traditional crawler treats a page as a document. It fetches the HTML, reads the links and
media references out of it, and moves on. `LinkExtractorService` works that way, and for a
server-rendered site it is the right model, because the server writes every identity into
the markup.

A client-rendered application breaks that model. The delivered HTML is a shell and a script.
The documents tab, the gallery, and the video player hold no URLs until someone clicks them.
The click runs code, the code calls an API, and only then does an identity — often an opaque
GUID in a URL — come into existence on the wire.

A DOM-reading crawler sees the shell, extracts nothing interesting, and finishes without an
error. That silence is the real danger. "No assets found" and "the crawler could not see the
assets" produce the same output, and only the first one is true.

## The answer: operate the page and watch the network

Interaction discovery is a second extraction source beside link extraction. It does not
read what is there; it does what a person would do and records what happens as a result. It
attaches a request ledger to a Playwright page, clicks each declared control in turn, waits
for the control's settle window, and keeps the requests it saw.

Two design choices follow from that.

The service is **asset-agnostic**. Its unit of work is "an identity revealed by an
interaction". It does not know whether the bytes behind a URL are JSON, a PDF, or a video,
and it does not try to download them. Narrowing to a class of interest through `include`,
and deciding what to fetch afterwards, stay with the caller. That keeps the service small and
lets it serve crawls it was never designed for.

The caller **declares the controls**. The service does not guess which buttons matter. Each
control carries a `label`, a name a person would use, and that label is copied onto every
request the control reveals. That is what turns `/api/v2/items/9f3a…` into "the Documents
tab of listing 42", and it is why the `label` field is required.

## Why in-place controls only

A sweep measures one document. Each request it records is a claim: "this page, when this
control was operated, asked for this URL." That claim holds only while the page under
measurement is still the page that was loaded.

A control that navigates — a link, a form submission, a script that changes the URL — swaps
in a different document. Any request recorded after that belongs to the new page, but the
ledger would credit it to the old one. Rather than return a result that mixes two documents,
the sweep fails with `SweepNavigatedAwayError` and names the control, the URL it left, and the
URL it reached.

The check is strict. It compares the whole URL, fragment included, because the service
cannot know whether a fragment change is cosmetic or a client-side route change. The
consequence for you: a control that leads somewhere is not a control to sweep. Crawl its
destination as a page of its own.

## Why absent attribution stays absent

Requests do not only follow clicks. The delivered markup makes its own: an `<img src>`, a
`<video src>`, a font, an analytics beacon. A simpler design would credit each request to the
most recent control. That would be wrong in a quiet, plausible way — a hero image would
appear to be "revealed by" whichever tab ran last.

The service opens an attribution window just before it clicks a control and closes it when
the settle window ends, whether the click succeeded or not. A request inside the window is
credited to that control. A request outside every window gets no `revealedBy` at all. Missing
data stays visibly missing rather than being filled with a guess.

The same rule shapes how the service sees the markup's own traffic. Those requests fire
while the document parses, which is before a ledger attached afterwards can exist. So the
sweep can do the navigation itself (`navigateTo`, with Playwright's `commit` wait state) with
the ledger already listening, and can observe for a baseline period (`baselineMs`) before the
first control. Requests in that period are recorded, and recorded as belonging to nobody.

Deduplication follows the same logic. A request is recorded once, at its first sighting, by
method and URL. If the markup requested it first, a later click that requests it again does
not take credit for it.

## Why no vacuous passes

An empty result list looks like an answer: "this page reveals nothing." Most of the time it
is a symptom instead — the selectors matched nothing, the settle window was too short, or the
filter rejected everything. A crawler that returns an empty success in those cases repeats
the failure of the DOM-reading crawler it was meant to replace.

So the sweep has no empty success. It fails, and it keeps the reasons apart:

- **`NoOracleDeclaredError`** — no controls were declared. Nothing was attempted, so there is
  nothing to conclude.
- **`NoControlsDrivenError`** — controls were declared, but none could be clicked. The page
  was never measured, and each control's failure reason is kept.
- **`NothingRevealedError`** — controls were clicked, and nothing passed the filter. This is
  the one case that might mean "the page truly reveals nothing", and the message says so
  alongside the likelier causes.
- **`SweepNavigationFailedError`** — the sweep's own navigation failed. This is kept separate
  so a local or network failure does not read as a fact about the target.

These are different problems with different fixes, so they are different errors. A single
"sweep failed" would send you to debug selectors when the real cause was a DNS failure.

A control that cannot be clicked does not end the sweep on its own. It goes into `skipped`
with the browser's reason, and the sweep continues, because one broken selector should not
throw away what the other controls revealed. Only when every control fails does the sweep
fail.

## What this means for you

- Declare controls with names you would want to read in a report.
- Sweep only controls that act in place, and crawl the destinations of the rest.
- Use `navigateTo` and `baselineMs` when the requests in the markup matter, and treat a
  missing `revealedBy` as "came with the page".
- Handle each error as its own case; none of them means "the page is empty".

## Related

- [How to discover requests that only an interaction reveals](../how-to/discover-interaction-revealed-requests.md)
- [Interaction discovery reference](../reference/interaction-discovery.md)
- [Link extractor reference](../reference/link-extractor.md) — the markup-reading source this
  one complements.
- [Web scraping concepts](./web-scraping-concepts.md)
