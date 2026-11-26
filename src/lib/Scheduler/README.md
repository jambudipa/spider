# Crawl scheduler

This folder holds the priority request queue and persistence model for a crawl
session. Higher priorities leave first; equal priorities leave in FIFO order.
Start with `SpiderScheduler.service.ts` to change request ordering, duplicate
handling, or session restoration.

The service owns the in-memory queue and its persistence snapshot. It uses
`SpiderConfig` only to normalise URLs before it creates fingerprints. Its
`layer` builds in the default `SpiderConfig.layer`, so a caller's configuration
does not reach it. Keep
fetching, parsing, and storage implementations outside this folder. Storage
enters through `StatePersistence` so the scheduler stays independent of a
specific backend.
