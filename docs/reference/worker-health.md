---
title: Worker health
doc-type: reference
sources: [src/lib/WorkerHealth/WorkerHealthMonitor.service.ts, src/lib/Spider/Spider.defaults.ts]
---

# Worker health

> **TL;DR:** `WorkerHealthMonitor` is a standalone service that records worker activity and
> reports workers with no activity for longer than a threshold. The default threshold is
> 300 000 ms; `WorkerHealthMonitor.WithThreshold(ms)` sets another. It is independent of
> `SpiderConfig`: `SpiderService` runs its own stale-worker checks, which the
> `staleWorkerThresholdMs` option controls.

## Imports

| Import path | Exports |
| --- | --- |
| `@jambudipa/spider` | `WorkerHealthMonitor` |

## WorkerHealthMonitor

A service tag with key `'@jambudipa.io/WorkerHealthMonitor'`. Each layer builds a new,
isolated registry of workers.

<!-- snippet-check: skip signature shorthand: uses … placeholders -->
```ts
class WorkerHealthMonitor extends Context.Service<WorkerHealthMonitor, {
  readonly recordActivity: (
    workerId: string,
    domain: string,
    activity: { url?: string; fetchStart?: boolean }
  ) => Effect.Effect<void>
  readonly removeWorker: (workerId: string) => Effect.Effect<void>
  readonly getStuckWorkers: Effect.Effect<WorkerStatus[]>
  readonly startMonitoring: Effect.Effect<void>
}>() {
  static readonly make: Effect.Effect<…>
  static readonly layer: Layer.Layer<WorkerHealthMonitor>
  static WithThreshold: (
    stuckThresholdMs: number
  ) => Layer.Layer<WorkerHealthMonitor, ConfigError>
}
```

The `WorkerStatus` type is not exported. Its fields are:

| Field | Type | Contract |
| --- | --- | --- |
| `workerId` | `string` | The worker's identifier. |
| `domain` | `string` | The domain from the latest `recordActivity` call. |
| `currentUrl` | `string` (optional) | The latest `url` that a `recordActivity` call supplied. |
| `lastActivity` | `DateTime.Utc` | The time of the latest `recordActivity` call. |
| `fetchStartTime` | `DateTime.Utc` (optional) | The time of the latest call with `fetchStart: true`. |

### layer and make

`layer` provides a monitor with the default threshold of 300 000 ms. `make` is the Effect
that builds that monitor.

```ts
import { WorkerHealthMonitor } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const monitor = yield* WorkerHealthMonitor
  yield* monitor.recordActivity('worker-1', 'example.com', { url: 'https://example.com/' })
})

Effect.runPromise(program.pipe(Effect.provide(WorkerHealthMonitor.layer)))
```

### WithThreshold

Builds a monitor layer with a custom threshold.

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `stuckThresholdMs` | `number` | Yes | Milliseconds of inactivity after which a worker counts as stuck. Integer from 1 to 2 147 483 647. |

**Returns:** `Layer.Layer<WorkerHealthMonitor, ConfigError>`.

**Failures:** layer construction fails with `ConfigError` when `stuckThresholdMs` is out of
range or not an integer. Its `field` is `'WorkerHealthMonitor.WithThreshold.stuckThresholdMs'`.

```ts
import { WorkerHealthMonitor } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const monitor = yield* WorkerHealthMonitor
  return yield* monitor.getStuckWorkers
})

Effect.runPromise(program.pipe(Effect.provide(WorkerHealthMonitor.WithThreshold(60_000))))
```

### recordActivity

Creates or refreshes a worker record.

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `workerId` | `string` | Yes | The record key. |
| `domain` | `string` | Yes | Replaces the stored domain. |
| `activity.url` | `string` | No | Replaces `currentUrl`. When omitted, the earlier value stays. |
| `activity.fetchStart` | `boolean` | No | When `true`, sets `fetchStartTime` to now. Otherwise the earlier value stays. |

**Returns:** `Effect<void>`. It sets `lastActivity` to now.

### removeWorker

Deletes a worker record. An unknown `workerId` has no effect.

| Parameter | Type | Required | Contract |
| --- | --- | --- | --- |
| `workerId` | `string` | Yes | The record to delete. |

**Returns:** `Effect<void>`.

### getStuckWorkers

An Effect, not a function. It reads the registry once and does not change it.

**Returns:** `Effect<WorkerStatus[]>` — the workers whose `lastActivity` is more than the
threshold before now. A worker whose `lastActivity` is later than now, for example after a
clock change, is skipped.

### startMonitoring

An Effect, not a function. Every 30 seconds it reads the stuck workers and writes one
warning log record for each, with the message `'worker stuck detected'`. The interval is
fixed. The Effect does not complete on its own, so run it in a forked fibre.

Each record carries these log annotations:

| Annotation | Value |
| --- | --- |
| `event` | `'worker_stuck_detected'` |
| `domain` | The worker's domain |
| `workerId` | The worker's identifier |
| `currentUrl` | The worker's latest URL, when known |
| `lastActivity` | ISO 8601 time of the latest activity |
| `inactiveMs` | Milliseconds since the latest activity |
| `fetchStartTime` | ISO 8601 time of the latest fetch start, or `'N/A'` |

The monitor only logs. It does not interrupt or remove a stuck worker.

```ts
import { WorkerHealthMonitor } from '@jambudipa/spider'
import { Effect } from 'effect'

const program = Effect.gen(function* () {
  const monitor = yield* WorkerHealthMonitor
  yield* Effect.forkChild(monitor.startMonitoring)

  yield* monitor.recordActivity('worker-1', 'example.com', { fetchStart: true })
  // … do the work …
  yield* monitor.removeWorker('worker-1')
})

Effect.runPromise(
  program.pipe(Effect.scoped, Effect.provide(WorkerHealthMonitor.layer)),
)
```

## Relation to the spider's own checks

`SpiderService` does not use `WorkerHealthMonitor`. It runs its own heartbeat and stale-worker
scan, configured by these [configuration](./configuration.md#worker-health) options:

| Option | Default |
| --- | --- |
| `staleWorkerThresholdMs` | `300_000` |
| `staleWorkerCheckIntervalMs` | `15_000` |
| `workerHeartbeatMode` | `'per-iteration'` |

Both surfaces share the 300 000 ms default threshold. Changing one does not change the other.

## Related pages

- [Configuration](./configuration.md#worker-health) — the spider's worker-health options.
- [How to tune worker health](../how-to/tune-worker-health.md).
- [Errors](./errors.md) — `ConfigError`.
