/**
 * Compile-time checks that options the crawl never read are gone from the
 * public types (docs/bugs.md #16, #17, #19). Each `@ts-expect-error` fails
 * `npm run typecheck:test` if its option comes back.
 */

import { describe, expect, it } from 'vitest';
import type { SpiderLinkExtractionOptions } from '../../../lib/Spider/Spider.service.js';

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
});
