/**
 * Compile-time checks that options the crawl never read are gone from the
 * public types (docs/bugs.md #16, #17, #19). Each `@ts-expect-error` fails
 * `npm run typecheck:test` if its option comes back.
 */

import { describe, expect, it } from 'vitest';
import type { SpiderLinkExtractionOptions } from '../../../lib/Spider/Spider.service.js';
import type { IRateLimitMiddleware } from '../../../lib/api-facades.js';
import type { SpiderConfigOptions } from '../../../lib/Config/SpiderConfig.service.js';

describe('removed options', () => {
  it('should reject crawl options that the crawl does not read (bug 17)', () => {
    const options: SpiderLinkExtractionOptions = {
      // @ts-expect-error -- removed: the crawl never read it
      useEnhancedExtraction: true,
    };
    const replace: SpiderLinkExtractionOptions = {
      // @ts-expect-error -- removed: the crawl never read it
      replaceBasicExtraction: false,
    };
    expect([options, replace]).toHaveLength(2);
  });

  it('should reject a concurrency limit that RateLimitMiddleware cannot enforce (bug 19)', () => {
    const config: Parameters<IRateLimitMiddleware['create']>[0] = {
      maxRequestsPerSecondPerDomain: 2,
      // @ts-expect-error -- removed: processRequest has no matching release
      maxConcurrentRequests: 5,
    };
    expect(config.maxRequestsPerSecondPerDomain).toBe(2);
  });

  it('should reject spider options that duplicate the worker and delay settings (bug 16)', () => {
    const concurrent: Partial<SpiderConfigOptions> = {
      // @ts-expect-error -- removed: use maxConcurrentWorkers and concurrency
      maxConcurrentRequests: 10,
    };
    const perSecond: Partial<SpiderConfigOptions> = {
      // @ts-expect-error -- removed: use requestDelayMs
      maxRequestsPerSecondPerDomain: 2,
    };
    expect([concurrent, perSecond]).toHaveLength(2);
  });
});
