/**
 * Regression tests for the crawl defects recorded in `docs/bugs.md`.
 *
 * Each test drives a real `SpiderService.crawl` against a mocked
 * `globalThis.fetch` that serves a small in-memory site, then asserts on the
 * results and events the crawl produced.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Deferred, Effect, Fiber, Layer, Logger, Option, Ref, References, Sink } from 'effect';
import { SpiderService } from '../../../lib/Spider/Spider.service.js';
import type {
  CrawlResult,
  SpiderLinkExtractionOptions,
} from '../../../lib/Spider/Spider.service.js';
import {
  SpiderConfig,
  makeSpiderConfig,
  type SpiderConfigOptions,
} from '../../../lib/Config/SpiderConfig.service.js';
import {
  SpiderEventSink,
  type SpiderEvent,
} from '../../../lib/Logging/SpiderEventSink.js';
import type { HttpAdapter } from '../../../lib/HttpAdapter/HttpAdapter.types.js';
import type { SpiderMiddleware } from '../../../lib/Middleware/SpiderMiddleware.js';
import { SpiderResponse } from '../../../lib/Middleware/types.js';

afterEach(() => {
  vi.restoreAllMocks();
});

/** A site of `path -> html`; unknown paths answer 404. */
type Site = Record<string, string>;

/** Mock `fetch` to serve `site` by URL path. */
const serveSite = (site: Site) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const body = site[url.pathname];
    return body === undefined
      ? new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } })
      : new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
  });

/** Build a page whose body links to each of `links`. */
const page = (title: string, links: string[] = [], extra = '') =>
  `<html><head><title>${title}</title></head><body>${extra}${links
    .map((l) => `<a href="${l}">${l}</a>`)
    .join('')}</body></html>`;

/** Run one crawl and collect every result and event it produced. */
const runCrawl = async (
  startUrls: string | string[],
  options: Partial<SpiderConfigOptions>,
  crawlOptions?: SpiderLinkExtractionOptions
) => {
  const events = await Effect.runPromise(Ref.make<SpiderEvent[]>([]));
  const results: CrawlResult[] = [];
  const config = makeSpiderConfig({
    ignoreRobotsTxt: true,
    requestDelayMs: 0,
    maxConcurrentWorkers: 1,
    concurrency: 1,
    ...options,
  });
  const returned = await Effect.runPromise(
    Effect.gen(function* () {
      const spider = yield* SpiderService;
      return yield* spider.crawl(
        startUrls,
        Sink.forEach((r: CrawlResult) => Effect.sync(() => results.push(r))),
        crawlOptions
      );
    }).pipe(
      Effect.provide(
        SpiderService.layer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              SpiderConfig.layerWith(config),
              Layer.succeed(SpiderEventSink, {
                emit: (event) => Ref.update(events, (xs) => [...xs, event]),
              })
            )
          )
        )
      )
    )
  );
  return {
    returned,
    results,
    events: await Effect.runPromise(Ref.get(events)),
  };
};

const ofTag = <T extends SpiderEvent['_tag']>(events: SpiderEvent[], tag: T) =>
  events.filter((e): e is Extract<SpiderEvent, { _tag: T }> => e._tag === tag);

describe('crawl regressions (docs/bugs.md)', () => {
  it('should emit one PageScraped event per page when maxPages stops a domain (bug 13)', async () => {
    serveSite({
      '/': page('home', ['/a', '/b', '/c']),
      '/a': page('a'),
      '/b': page('b'),
      '/c': page('c'),
    });
    const { events } = await runCrawl('https://bug13.test/', { maxPages: 2 });
    const scraped = ofTag(events, 'PageScraped').map((e) => e.url);
    expect(scraped).toEqual([...new Set(scraped)]);
  });

  it('should apply extractData to discovered pages when it is set on the crawl (bug 4)', async () => {
    serveSite({
      '/': page('home', ['/child'], '<h1>Home</h1>'),
      '/child': page('child', [], '<h1>Child</h1>'),
    });
    const { results } = await runCrawl(
      'https://bug4.test/',
      {},
      { extractData: { heading: 'h1' } }
    );
    const headings = Object.fromEntries(
      results.flatMap((r) =>
        r._tag === 'ok'
          ? [[new URL(r.pageData.url).pathname, r.pageData.extractedData?.heading]]
          : []
      )
    );
    expect(headings).toEqual({ '/': 'Home', '/child': 'Child' });
  });

  it('should crawl the start URL only when maxDepth is 0 (bug 9)', async () => {
    serveSite({ '/': page('home', ['/a']), '/a': page('a') });
    const { results } = await runCrawl('https://bug9.test/', { maxDepth: 0 });
    expect(results.map((r) => r.depth)).toEqual([0]);
  });

  it('should reject maxPages 0 when the config is built (bug 9)', () => {
    expect(() => makeSpiderConfig({ maxPages: 0 })).toThrow(/maxPages/);
    expect(() => makeSpiderConfig({ maxDepth: -1 })).toThrow(/maxDepth/);
  });

  it('should resolve crawl with the domain and page totals when it completes (bug 11)', async () => {
    serveSite({ '/': page('home', ['/a']), '/a': page('a') });
    const { returned } = await runCrawl(['https://bug11-a.test/', 'https://bug11-b.test/'], {});
    expect(returned).toEqual({ completed: true, totalDomains: 2, totalPages: 4 });
  });

  it('should count only fetched pages in the totals when robots.txt refuses a URL (bug 15)', async () => {
    serveSite({
      '/robots.txt': 'User-agent: *\nDisallow: /private',
      '/': page('home', ['/a', '/private']),
      '/a': page('a'),
      '/private': page('private'),
    });
    const { events } = await runCrawl('https://bug15.test/', {
      ignoreRobotsTxt: false,
    });
    expect(ofTag(events, 'RobotsBlocked').map((e) => e.url)).toEqual([
      'https://bug15.test/private',
    ]);
    expect(ofTag(events, 'DomainComplete')[0]?.pagesScraped).toBe(2);
    expect(ofTag(events, 'SpiderComplete')[0]?.details?.totalPages).toBe(2);
  });

  it('should report the pages scraped so far in SpiderStoppedEvent when the crawl is aborted (bug 14)', async () => {
    const site: Site = { '/': page('home', ['/slow']) };
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      );
      const body = site[url.pathname];
      if (body !== undefined) {
        return Promise.resolve(
          new Response(body, { status: 200, headers: { 'content-type': 'text/html' } })
        );
      }
      // `/slow` hangs until the crawl aborts it.
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        );
      });
    });
    const events = await Effect.runPromise(Ref.make<SpiderEvent[]>([]));
    const config = makeSpiderConfig({
      ignoreRobotsTxt: true,
      requestDelayMs: 0,
      maxConcurrentWorkers: 1,
      concurrency: 1,
      stopMode: { kind: 'interrupt', gracePeriodMs: 200 },
      fetchRetry: { maxAttempts: 1, baseBackoffMs: 0, retryOn: [] },
    });
    await Effect.runPromise(
      Effect.gen(function* () {
        const stop = yield* Deferred.make<void>();
        const spider = yield* SpiderService;
        const fiber = yield* Effect.forkChild(
          spider.crawl('https://bug14.test/', Sink.drain, { externalStopSignal: stop })
        );
        yield* Effect.sleep(300);
        yield* Deferred.succeed(stop, undefined);
        yield* Fiber.join(fiber);
      }).pipe(
        Effect.provide(
          SpiderService.layer.pipe(
            Layer.provideMerge(
              Layer.mergeAll(
                SpiderConfig.layerWith(config),
                Layer.succeed(SpiderEventSink, {
                  emit: (event) => Ref.update(events, (xs) => [...xs, event]),
                })
              )
            )
          )
        )
      )
    );
    const stopped = ofTag(await Effect.runPromise(Ref.get(events)), 'SpiderStopped');
    expect(stopped.map((e) => e.totalPages)).toEqual([1]);
  }, 10_000);

  it('should report an HttpAdapter defect as a CrawlResultError of kind other (bug 7)', async () => {
    const adapter: HttpAdapter = {
      fetch: (req) =>
        new URL(req.url).pathname === '/boom'
          ? Effect.die(new Error('adapter finalizer bug'))
          : Effect.succeed({
              url: req.url,
              statusCode: 200,
              headers: { 'content-type': 'text/html' },
              body: page('home', ['/boom', '/ok']),
            }),
    };
    serveSite({ '/': page('home') });
    const { results } = await runCrawl('https://bug7.test/', { httpAdapter: adapter });
    const byPath = Object.fromEntries(
      results.map((r) => [
        new URL(r._tag === 'ok' ? r.pageData.url : r.url).pathname,
        r._tag === 'ok' ? 'ok' : r.error.kind,
      ])
    );
    expect(byPath).toEqual({ '/': 'ok', '/boom': 'other', '/ok': 'ok' });
  });

  it('should emit SpiderErrorEvent when a worker dies outside the fetch (bug 12)', async () => {
    serveSite({ '/': page('home') });
    const events = await Effect.runPromise(Ref.make<SpiderEvent[]>([]));
    await Effect.runPromise(
      Effect.gen(function* () {
        const spider = yield* SpiderService;
        return yield* spider.crawl('https://bug12.test/', Sink.drain);
      }).pipe(
        Effect.provide(
          SpiderService.layer.pipe(
            Layer.provideMerge(
              Layer.mergeAll(
                SpiderConfig.layerWith(
                  makeSpiderConfig({ ignoreRobotsTxt: true, requestDelayMs: 0, maxConcurrentWorkers: 1 })
                ),
                Layer.succeed(SpiderEventSink, {
                  emit: (event) =>
                    event._tag === 'PageScraped'
                      ? Effect.die(new Error('sink bug'))
                      : Ref.update(events, (xs) => [...xs, event]),
                })
              )
            )
          )
        )
      )
    );
    const errors = ofTag(await Effect.runPromise(Ref.get(events)), 'SpiderError');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.details).toMatchObject({ domain: 'bug12.test' });
    expect(String(errors[0]?.details?.cause)).toContain('sink bug');
  });

  it('should obey the robots.txt group for the configured user agent during a crawl (bug 6)', async () => {
    serveSite({
      '/robots.txt': 'User-agent: *\nDisallow: /\n\nUser-agent: MyBot\nDisallow: /secret',
      '/': page('home', ['/a', '/secret']),
      '/a': page('a'),
      '/secret': page('secret'),
    });
    const { results, events } = await runCrawl('https://bug6.test/', {
      ignoreRobotsTxt: false,
      userAgent: 'MyBot/1.0',
    });
    expect(results.map((r) => (r._tag === 'ok' ? new URL(r.pageData.url).pathname : r.url)).sort()).toEqual(['/', '/a']);
    expect(ofTag(events, 'RobotsBlocked').map((e) => e.url)).toEqual(['https://bug6.test/secret']);
  });

  it('should return a redirect response as is when followRedirects is false (bug 16)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) =>
      init?.redirect === 'manual'
        ? new Response(null, { status: 301, headers: { location: 'https://bug16.test/moved' } })
        : new Response(page('followed'), { status: 200, headers: { 'content-type': 'text/html' } })
    );
    const { results } = await runCrawl('https://bug16.test/', { followRedirects: false });
    expect(results.map((r) => (r._tag === 'ok' ? r.pageData.statusCode : r.error.kind))).toEqual([301]);
    const pageFetch = fetchSpy.mock.calls.find(([, init]) => init?.method !== 'HEAD');
    expect(pageFetch?.[1]?.redirect).toBe('manual');
  });

  describe('respectNoFollow (bug 16)', () => {
    const site: Site = {
      '/': page('home', ['/a', '/meta'], '<a rel="external nofollow" href="/skip">skip</a>'),
      '/a': page('a'),
      '/skip': page('skip'),
      '/meta': `<html><head><meta name="robots" content="noindex, nofollow"></head><body><a href="/behind-meta">x</a></body></html>`,
      '/behind-meta': page('behind meta'),
    };
    const paths = (results: CrawlResult[]) =>
      results.flatMap((r) => (r._tag === 'ok' ? [new URL(r.pageData.url).pathname] : [])).sort();

    it('should not queue rel=nofollow links or links on a nofollow page when respectNoFollow is true', async () => {
      serveSite(site);
      const { results } = await runCrawl('https://bug16n.test/', {});
      expect(paths(results)).toEqual(['/', '/a', '/meta']);
    });

    it('should follow every link when respectNoFollow is false', async () => {
      serveSite(site);
      const { results } = await runCrawl('https://bug16n.test/', { respectNoFollow: false });
      expect(paths(results)).toEqual(['/', '/a', '/behind-meta', '/meta', '/skip']);
    });
  });

  it('should run the configured middleware around each fetch (bug 5)', async () => {
    const seenHeaders: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      seenHeaders.push(new Headers(init?.headers).get('x-mw') ?? '');
      if (url.pathname === '/fail') throw new TypeError('fetch failed');
      return new Response(page('home', ['/fail']), { status: 200, headers: { 'content-type': 'text/html' } });
    });
    const middleware: SpiderMiddleware = {
      processRequest: (request) => Effect.succeed(request.withHeaders({ 'X-MW': 'on' })),
      processResponse: (response) =>
        Effect.succeed(response.withPageData({ ...response.pageData, title: 'from middleware' })),
      processException: (_error, request) =>
        Effect.succeed(
          Option.some(
            SpiderResponse.fromPageData({
              url: request.task.url,
              html: '<html></html>',
              title: 'recovered',
              metadata: {},
              statusCode: 200,
              headers: {},
              fetchedAt: new Date(),
              scrapeDurationMs: 0,
              depth: request.task.depth,
            })
          )
        ),
    };
    const { results } = await runCrawl('https://bug5.test/', {
      middleware: [middleware],
      fetchRetry: { maxAttempts: 1, baseBackoffMs: 0, retryOn: [] },
    });
    const titles = Object.fromEntries(
      results.map((r) => [
        new URL(r._tag === 'ok' ? r.pageData.url : r.url).pathname,
        r._tag === 'ok' ? r.pageData.title : r.error.kind,
      ])
    );
    expect(titles).toEqual({ '/': 'from middleware', '/fail': 'recovered' });
    expect(seenHeaders.filter((h) => h === 'on').length).toBeGreaterThanOrEqual(2);
  });

  it('should send crawl logs to a logger provided outside SpiderService.layer (bug 24)', async () => {
    serveSite({ '/': page('home') });
    const messages: string[] = [];
    const logger = Logger.make(({ message }) => {
      messages.push(Array.isArray(message) ? message.join(' ') : String(message));
    });
    await Effect.runPromise(
      // The two provides are the subject of the test: the README provides the
      // logger outside SpiderService.layer, in a second call.
      // @effect-diagnostics-next-line multipleEffectProvide:off
      Effect.gen(function* () {
        const spider = yield* SpiderService;
        return yield* spider.crawl('https://bug24.test/', Sink.drain);
      }).pipe(
        Effect.provide(
          SpiderService.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                SpiderConfig.layerWith(
                  makeSpiderConfig({ ignoreRobotsTxt: true, requestDelayMs: 0, maxConcurrentWorkers: 1 })
                ),
                Layer.succeed(SpiderEventSink, { emit: () => Effect.void })
              )
            )
          )
        ),
        Effect.provide(
          Layer.mergeAll(
            Logger.layer([logger]),
            Layer.succeed(References.MinimumLogLevel, 'Debug')
          )
        )
      )
    );
    expect(messages.length).toBeGreaterThan(0);
  });

  it('should send crawl logs to a logger provided inside SpiderService.layer (bug 24)', async () => {
    serveSite({ '/': page('home') });
    const messages: string[] = [];
    const logger = Logger.make(({ message }) => {
      messages.push(Array.isArray(message) ? message.join(' ') : String(message));
    });
    await Effect.runPromise(
      Effect.gen(function* () {
        const spider = yield* SpiderService;
        return yield* spider.crawl('https://bug24-inner.test/', Sink.drain);
      }).pipe(
        Effect.provide(
          SpiderService.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                SpiderConfig.layerWith(
                  makeSpiderConfig({ ignoreRobotsTxt: true, requestDelayMs: 0, maxConcurrentWorkers: 1 })
                ),
                Layer.succeed(SpiderEventSink, { emit: () => Effect.void }),
                Logger.layer([logger]),
                Layer.succeed(References.MinimumLogLevel, 'Debug')
              )
            )
          )
        )
      )
    );
    expect(messages.length).toBeGreaterThan(0);
  });
});
