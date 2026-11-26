---
title: Explanation
doc-type: index
---

# Explanation

Understanding-oriented pages about why Spider works the way it does. Read them away from
the keyboard; for steps, use the [how-to guides](../how-to/README.md).

- [About Spider's architecture](architecture.md) — the services, the per-domain workers, the
  result channel, and the two observability channels.
- [About web scraping concepts](web-scraping-concepts.md) — crawling and extraction, and how
  each concept maps to Spider's behaviour.
- [About the retry layers](retry-layers.md) — fetch-level and domain-level retries, heartbeat
  budgets, and graceful versus interrupt stops.
- [Why robots.txt availability is not permission](robots-availability-and-permission.md) —
  why an unreachable `robots.txt` refuses and a missing one allows.
- [Why interaction-driven discovery works the way it does](interaction-driven-discovery.md) —
  in-place controls, honest attribution, and no vacuous passes.
