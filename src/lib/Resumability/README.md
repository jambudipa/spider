# Resumability

This folder persists crawler scheduler state when a caller asks it to. The crawl in `SpiderService` does not save state, and `SpiderService.resume` does not crawl. It defines the service, the persistence contracts, and the strategies that select full-state, delta, or hybrid storage.

Start with `Resumability.service.ts` when you need to configure the service. Read `types.ts` before you add a backend or change a storage contract. Read `strategies.ts` when you change snapshot, replay, or compaction behavior.

Keep storage I/O behind `StorageBackend`. A strategy chooses when data is saved. A backend decides where it is saved. Do not put database or Redis client code in a strategy.

The `backends/` folder contains supported storage adapters. It does not contain scheduler state definitions or crawl orchestration.
