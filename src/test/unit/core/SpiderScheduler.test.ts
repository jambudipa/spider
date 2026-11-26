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
});
