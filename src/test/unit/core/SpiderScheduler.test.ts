/**
 * SpiderSchedulerService tests: configuration wiring and queue order.
 */

import { describe, expect, it } from 'vitest';
import { Effect, Layer } from 'effect';
import { SpiderSchedulerService } from '../../../lib/Scheduler/SpiderScheduler.service.js';
import {
  SpiderConfig,
  makeSpiderConfig,
} from '../../../lib/Config/SpiderConfig.service.js';

const runScheduler = <A, E>(
  effect: Effect.Effect<A, E, SpiderSchedulerService>,
  options: Parameters<typeof makeSpiderConfig>[0] = {}
) =>
  Effect.runPromise(
    effect.pipe(
      Effect.provide(
        SpiderSchedulerService.layer.pipe(
          Layer.provide(SpiderConfig.layerWith(makeSpiderConfig(options)))
        )
      )
    )
  );

describe('SpiderSchedulerService', () => {
  it('should use the caller-provided SpiderConfig when it builds fingerprints (docs/bugs.md #8)', async () => {
    const accepted = await runScheduler(
      Effect.gen(function* () {
        const scheduler = yield* SpiderSchedulerService;
        const first = yield* scheduler.enqueue({ url: 'https://x.test/a/', depth: 0 });
        const second = yield* scheduler.enqueue({ url: 'https://x.test/a', depth: 0 });
        return [first, second];
      }),
      { normalizeUrlsForDeduplication: false }
    );
    expect(accepted).toEqual([true, true]);
  });

  it('should dequeue the highest priority first and keep FIFO order within a priority (docs/bugs.md #10)', async () => {
    const order = await runScheduler(
      Effect.gen(function* () {
        const scheduler = yield* SpiderSchedulerService;
        yield* scheduler.enqueue({ url: 'https://x.test/low', depth: 0 }, 1);
        yield* scheduler.enqueue({ url: 'https://x.test/high-1', depth: 0 }, 10);
        yield* scheduler.enqueue({ url: 'https://x.test/mid', depth: 0 }, 5);
        yield* scheduler.enqueue({ url: 'https://x.test/high-2', depth: 0 }, 10);
        const urls: string[] = [];
        while (!(yield* scheduler.isEmpty())) {
          urls.push((yield* scheduler.dequeue()).request.url);
        }
        return urls;
      })
    );
    expect(order).toEqual([
      'https://x.test/high-1',
      'https://x.test/high-2',
      'https://x.test/mid',
      'https://x.test/low',
    ]);
  });
});
