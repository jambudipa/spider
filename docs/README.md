---
title: Spider documentation
doc-type: index
---

# Spider documentation

`@jambudipa/spider` is an Effect-based web crawler for Node.js. These pages are for
TypeScript developers who install the package and build crawlers with it. The main entry
point is `SpiderService.crawl`, configured with `makeSpiderConfig`.

## Start here

- [Crawl your first site with Spider](tutorials/getting-started.md) — run a local practice
  site, crawl it, follow links, and watch `robots.txt` refuse a page.

## Get a task done

The [how-to guides](how-to/README.md) solve one goal each: crawling behind a login,
extracting data, saving progress, stopping early, retrying, custom HTTP adapters,
`robots.txt`, events and logs, worker health, and interaction-driven discovery.

## Look something up

The [reference](reference/README.md) describes every public export, one page per module.
Begin with the [package entry point](reference/api-reference.md), which maps all exports to
their pages, or with [configuration](reference/configuration.md).

## Understand the design

The [explanations](explanation/README.md) cover the architecture, the retry layers, the
`robots.txt` policy, and why interaction-driven discovery works the way it does.

## Other sections

- [tutorials/](tutorials/README.md) — learning-oriented lessons.
- [Known bugs](bugs.md) — open defects, where they are, and what they break.
