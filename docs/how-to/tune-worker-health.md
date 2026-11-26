---
title: How to tune worker health detection
doc-type: how-to
sources: [src/lib/Config/SpiderConfig.service.ts, src/lib/Spider/Spider.defaults.ts, src/lib/Spider/Spider.service.ts, src/lib/WorkerHealth/]
---

# How to tune worker health detection

> **TL;DR:** Set `staleWorkerThresholdMs` above the worst-case time of one task, and set
> `workerHeartbeatMode: 'per-attempt'` when one attempt can be slow. Change
> `staleWorkerCheckIntervalMs` only for tests. For the standalone `WorkerHealthMonitor`
> service, provide `WorkerHealthMonitor.WithThreshold(ms)`.

## When you need this

Each worker records a heartbeat, and a monitor scans for workers whose heartbeat is
older than a threshold. When it finds one, it logs a warning with
`event: 'worker_death_detected'` (fields `domain`, `workerId`, `lastSeenMs`) and stops
monitoring that worker. It does not stop or restart the worker.

Use this guide when you see that warning for a worker that was only busy, for example
behind a slow `HttpAdapter` or a long `fetchRetry` chain. Use it also when you want
the warning to appear sooner.

## Prerequisites

- A working crawl configured with `makeSpiderConfig`. See
  [Getting started](../tutorials/getting-started.md).
- The `fetchRetry` policy and the per-attempt timeout of your adapter.

## Steps

### 1. Work out the worst-case task time

One task can take up to:

```text
maxAttempts × per-attempt time + sum of the backoff delays
```

The backoff doubles from `baseBackoffMs`, so with 5 attempts and a 1 000 ms base the
delays are 1 + 2 + 4 + 8 = 15 s. The spider passes a `timeoutMs` of 30 000 ms to the
adapter. The built-in adapter then allows up to 10 s more to read the body. A custom
adapter can take longer if it enforces its own timeout.

Add about 30 s of headroom to the result. The default threshold of 300 000 ms (300 s)
covers the default `fetchRetry` policy with room to spare.

### 2. Raise the threshold and refresh the heartbeat between attempts

```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

export const config = makeSpiderConfig({
  workerHeartbeatMode: 'per-attempt',
  staleWorkerThresholdMs: 600_000,
  fetchRetry: {
    maxAttempts: 5,
    baseBackoffMs: 1000,
    retryOn: ['timeout', 'connection_refused'],
  },
});
```

| Option                       | Default            | Meaning                                                                  |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------ |
| `staleWorkerThresholdMs`     | `300_000`          | A worker with no heartbeat for longer than this is reported as dead.     |
| `staleWorkerCheckIntervalMs` | `15_000`           | How often the monitor scans for stale workers.                           |
| `workerHeartbeatMode`        | `'per-iteration'`  | When the heartbeat refreshes. See below.                                 |

`workerHeartbeatMode` takes two values:

- `'per-iteration'`: the heartbeat refreshes once, at the start of each worker-loop
  iteration. A whole retry chain runs between two heartbeats.
- `'per-attempt'`: the heartbeat also refreshes each time the retry schedule receives
  a failure, before the backoff delay. The threshold then has to cover only one
  attempt and one delay, not the whole chain.

Use `'per-attempt'` when one attempt can come close to
`staleWorkerThresholdMs / maxAttempts`.

`makeSpiderConfig` throws a `ConfigError` when `staleWorkerThresholdMs` or
`staleWorkerCheckIntervalMs` is not an integer from 1 to 2 147 483 647, or when
`workerHeartbeatMode` has another value.

### 3. Check the result

Raise the minimum log level to `Debug` to see one `event: 'worker_heartbeat'` record
for each heartbeat. With `'per-attempt'` and many workers, this can be tens to
hundreds of records each second, so turn it on only while you diagnose. See
[How to observe crawl events and logs](observe-crawl-events-and-logs.md).

## Variations

### Detect stale workers quickly in a test

Lower both values so the detection runs in real time:

```typescript
import { makeSpiderConfig } from '@jambudipa/spider';

export const testConfig = makeSpiderConfig({
  staleWorkerThresholdMs: 2_000,
  staleWorkerCheckIntervalMs: 500,
});
```

Production crawls rarely need to change `staleWorkerCheckIntervalMs`.

### Use the standalone `WorkerHealthMonitor` service

`WorkerHealthMonitor` is a separate service for your own worker code. The spider's
crawl loop does not use it, and it does not read `SpiderConfig`. Its default threshold
is also 300 000 ms. Provide `WorkerHealthMonitor.WithThreshold` to change it:

```typescript
import { WorkerHealthMonitor } from '@jambudipa/spider';
import { Effect } from 'effect';

const program = Effect.gen(function* () {
  const monitor = yield* WorkerHealthMonitor;

  yield* monitor.recordActivity('worker-1', 'example.com', {
    url: 'https://example.com/slow',
    fetchStart: true,
  });

  const stuck = yield* monitor.getStuckWorkers;
  for (const worker of stuck) {
    console.log(`${worker.workerId} on ${worker.domain} is stuck at ${worker.currentUrl}`);
  }

  yield* monitor.removeWorker('worker-1');
});

Effect.runPromise(
  program.pipe(Effect.provide(WorkerHealthMonitor.WithThreshold(60_000)))
);
```

`WithThreshold` fails during layer construction with a `ConfigError` when the value is
not an integer from 1 to 2 147 483 647. Use `WorkerHealthMonitor.layer` for the
default threshold. `startMonitoring` runs a loop that logs a warning with
`event: 'worker_stuck_detected'` for each stuck worker every 30 s.

## Related

- [Worker health reference](../reference/worker-health.md): `WorkerHealthMonitor` in full.
- [Configuration reference](../reference/configuration.md): the worker options.
- [How to retry failed fetches and domains](retry-failed-domains.md): the
  `fetchRetry` policy that sets the task time.
- [How to use a custom HTTP adapter](use-a-custom-http-adapter.md): adapters with a
  long per-attempt time.
- [About the retry layers](../explanation/retry-layers.md): how heartbeat staleness
  and retry budgets interact.
