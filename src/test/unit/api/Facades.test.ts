/**
 * Compile-time checks that each service still satisfies its facade
 * interface in `api-facades.ts` (docs/bugs.md #22, #23, and the scheduler facade). The assignments
 * fail `npm run typecheck:test` when a facade drifts from its service.
 */

import { describe, expect, it } from 'vitest';
import { Effect } from 'effect';
import type {
  IMiddlewareManager,
  ISpider,
  ISpiderScheduler,
} from '../../../lib/api-facades.js';
import { MiddlewareManager } from '../../../lib/Middleware/SpiderMiddleware.js';
import { SpiderService } from '../../../lib/Spider/Spider.service.js';
import { SpiderSchedulerService } from '../../../lib/Scheduler/SpiderScheduler.service.js';

describe('api facades', () => {
  it('should be satisfied by the services they describe', () => {
    const check = Effect.gen(function* () {
      const manager: IMiddlewareManager = yield* MiddlewareManager;
      const spider: ISpider = yield* SpiderService;
      const scheduler: ISpiderScheduler = yield* SpiderSchedulerService;
      return [manager, spider, scheduler];
    });
    expect(check).toBeDefined();
  });
});
