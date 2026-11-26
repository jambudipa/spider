/**
 * Compile-time checks that each service still satisfies its facade
 * interface in `api-facades.ts` (docs/bugs.md #22). The assignments
 * fail `npm run typecheck:test` when a facade drifts from its service.
 */

import { describe, expect, it } from 'vitest';
import { Effect } from 'effect';
import type { IMiddlewareManager } from '../../../lib/api-facades.js';
import { MiddlewareManager } from '../../../lib/Middleware/SpiderMiddleware.js';

describe('api facades', () => {
  it('should be satisfied by the services they describe', () => {
    const check = Effect.gen(function* () {
      const manager: IMiddlewareManager = yield* MiddlewareManager;
      return [manager];
    });
    expect(check).toBeDefined();
  });
});
