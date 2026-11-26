/**
 * URL Deduplication Utilities
 * Effect-based URL normalization and deduplication with configurable strategies
 */

import { Effect, HashMap, HashSet, Option, Ref, Result } from 'effect';
import { ValidationError } from '../errors/effect-errors.js';

/**
 * Deduplication strategy options
 */
export interface DeduplicationStrategy {
  /**
   * How to handle www subdomain
   * - 'ignore': Treat www.example.com and example.com as the same
   * - 'preserve': Treat them as different domains
   * - 'prefer-www': Use www version when both exist
   * - 'prefer-non-www': Use non-www version when both exist
   */
  wwwHandling: 'ignore' | 'preserve' | 'prefer-www' | 'prefer-non-www';
  
  /**
   * How to handle URL protocols
   * - 'ignore': Treat http and https as the same
   * - 'preserve': Treat them as different
   * - 'prefer-https': Use https when both exist
   */
  protocolHandling: 'ignore' | 'preserve' | 'prefer-https';
  
  /**
   * How to handle trailing slashes
   */
  trailingSlashHandling: 'ignore' | 'preserve';
  
  /**
   * How to handle query parameters
   */
  queryParamHandling: 'ignore' | 'preserve' | 'sort';
  
  /**
   * How to handle URL fragments (hash)
   */
  fragmentHandling: 'ignore' | 'preserve';
}

/**
 * Default deduplication strategy
 */
export const DEFAULT_DEDUPLICATION_STRATEGY: DeduplicationStrategy = {
  wwwHandling: 'ignore',
  protocolHandling: 'prefer-https',
  trailingSlashHandling: 'ignore',
  queryParamHandling: 'preserve',
  fragmentHandling: 'ignore'
};

/**
 * URL with metadata for crawling
 */
export interface UrlWithMetadata {
  /** Stores the candidate URL before normalisation. */
  url: string;
  /** Carries caller-owned crawl data without affecting deduplication. */
  metadata?: Record<string, unknown>;
}

/**
 * Normalized URL result
 */
export interface NormalizedUrl {
  /** Stores the candidate URL before strategy rules apply. */
  original: string;
  /** Stores the URL after the selected strategy rules apply. */
  normalized: string;
  /** Stores the hostname used for domain-based deduplication. */
  domain: string;
  /** Preserves crawl metadata when the caller attaches it. */
  metadata?: Record<string, unknown>;
}

/**
 * Parse and validate a URL
 */
export const parseUrl = (url: string): Effect.Effect<URL, ValidationError> =>
  Effect.try({
    try: () => new URL(url),
    catch: () => ValidationError.url(url)
  });

/**
 * Normalize a URL according to the strategy
 */
export const normalizeUrl = (
  url: string,
  strategy: DeduplicationStrategy = DEFAULT_DEDUPLICATION_STRATEGY
): Effect.Effect<NormalizedUrl, ValidationError> =>
  Effect.gen(function* () {
    const parsed = yield* parseUrl(url);
    
    // Read properties (safe — getters work fine even after bundling)
    const protocol = strategy.protocolHandling === 'prefer-https' ? 'https:' : parsed.protocol;
    
    // Handle www subdomain
    let domain = parsed.hostname.toLowerCase();
    const hasWww = domain.startsWith('www.');
    const domainWithoutWww = hasWww ? domain.substring(4) : domain;
    
    switch (strategy.wwwHandling) {
      case 'ignore':
      case 'prefer-non-www':
        domain = domainWithoutWww;
        break;
      case 'prefer-www':
        if (!hasWww) {
          domain = `www.${domain}`;
        }
        break;
      case 'preserve':
        // Keep as is
        break;
    }
    
    // Handle trailing slash
    let pathname = parsed.pathname;
    if (strategy.trailingSlashHandling === 'ignore') {
      pathname = pathname.replace(/\/$/, '') || '/';
    }
    
    // Handle query parameters
    let search = '';
    if (strategy.queryParamHandling === 'ignore') {
      search = '';
    } else if (strategy.queryParamHandling === 'sort') {
      const params = new URLSearchParams(parsed.search);
      const sorted = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));
      const sortedSearch = new URLSearchParams(sorted).toString();
      search = sortedSearch ? `?${sortedSearch}` : '';
    } else {
      search = parsed.search;
    }
    
    // Handle fragment
    const hash = strategy.fragmentHandling === 'ignore' ? '' : parsed.hash;
    
    // Build normalized URL from parts (no mutation of URL object)
    const auth = parsed.username ? `${parsed.username}${parsed.password ? ':' + parsed.password : ''}@` : '';
    const port = parsed.port ? `:${parsed.port}` : '';
    const normalized = `${protocol}//${auth}${domain}${port}${pathname}${search}${hash}`;
    
    return {
      original: url,
      normalized,
      domain: domainWithoutWww
    };
  });

/**
 * Deduplicate a list of URLs with metadata.
 *
 * The kept URLs come back in the order their keys first appear in `urls`, so a
 * caller's priority order survives. A preferred `www` variant takes the slot of
 * the URL it replaces.
 */
export const deduplicateUrls = (
  urls: UrlWithMetadata[],
  strategy: DeduplicationStrategy = DEFAULT_DEDUPLICATION_STRATEGY
): Effect.Effect<{
  deduplicated: UrlWithMetadata[];
  skipped: Array<{ url: string; reason: string }>;
  stats: {
    total: number;
    unique: number;
    duplicates: number;
    invalid: number;
  };
}> =>
  Effect.gen(function* () {
    let domainMap = HashMap.empty<string, UrlWithMetadata>();
    // HashMap iterates in hash order, so the first-seen order of keys is kept
    // apart. A preferred variant replaces its value but keeps its slot.
    const keyOrder: string[] = [];
    const skipped: Array<{ url: string; reason: string }> = [];
    let invalidCount = 0;

    // Sequential loop — no concurrent fibers. This avoids pathological
    // slowdown when scoped layers are in the fiber context.
    for (const urlObj of urls) {
      const normalizeResult = yield* Effect.result(normalizeUrl(urlObj.url, strategy));

      if (Result.isFailure(normalizeResult)) {
        invalidCount++;
        skipped.push({ url: urlObj.url, reason: `Invalid URL: ${normalizeResult.failure.message}` });
        yield* Effect.logWarning(`Invalid URL skipped: ${urlObj.url}`);
        continue;
      }

      const normalized = normalizeResult.success;
      const key = strategy.wwwHandling === 'preserve'
        ? normalized.normalized
        : normalized.domain;

      const existingOption = HashMap.get(domainMap, key);

      if (Option.isNone(existingOption)) {
        domainMap = HashMap.set(domainMap, key, urlObj);
        keyOrder.push(key);
      } else {
        const existing = existingOption.value;
        let shouldReplace = false;
        if (strategy.wwwHandling === 'prefer-www') {
          const existingHasWww = existing.url.includes('://www.');
          const newHasWww = urlObj.url.includes('://www.');
          shouldReplace = !existingHasWww && newHasWww;
        } else if (strategy.wwwHandling === 'prefer-non-www') {
          const existingHasWww = existing.url.includes('://www.');
          const newHasWww = urlObj.url.includes('://www.');
          shouldReplace = existingHasWww && !newHasWww;
        }

        if (shouldReplace) {
          domainMap = HashMap.set(domainMap, key, urlObj);
          skipped.push({ url: existing.url, reason: `Replaced by preferred variant: ${urlObj.url}` });
        } else {
          skipped.push({ url: urlObj.url, reason: `Duplicate of: ${existing.url}` });
        }
      }
    }

    const deduplicated = keyOrder.flatMap((key) =>
      Option.toArray(HashMap.get(domainMap, key))
    );

    return {
      deduplicated,
      skipped,
      stats: {
        total: urls.length,
        unique: deduplicated.length,
        duplicates: skipped.filter(s => s.reason.startsWith('Duplicate')).length,
        invalid: invalidCount
      }
    };
  });

/**
 * Create a URL deduplicator with stateful tracking
 */
export const createUrlDeduplicator = (
  strategy: DeduplicationStrategy = DEFAULT_DEDUPLICATION_STRATEGY
) => Effect.gen(function* () {
  const seenUrls = yield* Ref.make(HashSet.empty<string>());
  const urlStats = yield* Ref.make({
    processed: 0,
    unique: 0,
    duplicates: 0
  });

  return {
    /**
     * Check if a URL has been seen (after normalization)
     */
    hasSeenUrl: (url: string) =>
      Effect.gen(function* () {
        const normalized = yield* normalizeUrl(url, strategy);
        const seen = yield* Ref.get(seenUrls);
        return HashSet.has(seen, normalized.normalized);
      }),

    /**
     * Add a URL to the seen set
     */
    markUrlSeen: (url: string) =>
      Effect.gen(function* () {
        const normalized = yield* normalizeUrl(url, strategy);
        const seen = yield* Ref.get(seenUrls);

        if (HashSet.has(seen, normalized.normalized)) {
          yield* Ref.update(urlStats, stats => ({
            ...stats,
            processed: stats.processed + 1,
            duplicates: stats.duplicates + 1
          }));
          return false; // Was duplicate
        } else {
          yield* Ref.set(seenUrls, HashSet.add(seen, normalized.normalized));
          yield* Ref.update(urlStats, stats => ({
            ...stats,
            processed: stats.processed + 1,
            unique: stats.unique + 1
          }));
          return true; // Was unique
        }
      }),

    /**
     * Get deduplication statistics
     */
    getStats: () => Ref.get(urlStats),

    /**
     * Reset the deduplicator
     */
    reset: () =>
      Effect.gen(function* () {
        yield* Ref.set(seenUrls, HashSet.empty<string>());
        yield* Ref.set(urlStats, {
          processed: 0,
          unique: 0,
          duplicates: 0
        });
      })
  };
});
