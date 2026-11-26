/**
 * Crawl-level resumability tests (docs/bugs.md #1, #2): `crawl` saves its
 * progress through `saveState`, and `resume` crawls what is still pending.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Effect, Layer, Option, Sink } from 'effect';
import { SpiderService } from '../../../lib/Spider/Spider.service.js';
import type { CrawlResult } from '../../../lib/Spider/Spider.service.js';
import {
  SpiderConfig,
  makeSpiderConfig,
} from '../../../lib/Config/SpiderConfig.service.js';
import { SpiderEventSinkNoop } from '../../../lib/Logging/SpiderEventSink.js';
import {
  PriorityRequest,
  SpiderState,
  SpiderStateKey,
  type StatePersistence,
} from '../../../lib/Scheduler/SpiderScheduler.service.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const html = (title: string) =>
  `<html><head><title>${title}</title></head><body></body></html>`;

const serve = () =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new Response(html(url), { status: 200, headers: { 'content-type': 'text/html' } });
  });

/** A persistence that keeps every saved state, oldest first. */
const recordingPersistence = () => {
  const saves: SpiderState[] = [];
  const persistence: StatePersistence = {
    saveState: (_k, state) => Effect.sync(() => void saves.push(state)),
    loadState: () => Effect.sync(() => Option.fromNullishOr(saves.at(-1))),
    deleteState: () => Effect.sync(() => void (saves.length = 0)),
  };
  return { saves, persistence };
};

const key = new SpiderStateKey({
  id: 'resume-test',
  timestamp: new Date('2026-01-01T00:00:00Z'),
  name: 'Resume test',
});

const spiderLayer = (enableResumability: boolean) =>
  SpiderService.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        SpiderConfig.layerWith(
          makeSpiderConfig({
            enableResumability,
            ignoreRobotsTxt: true,
            requestDelayMs: 0,
            maxConcurrentWorkers: 1,
            concurrency: 1,
            maxDepth: 0,
          })
        ),
        SpiderEventSinkNoop
      )
    )
  );

const pending = (state: SpiderState | undefined) =>
  (state?.pendingRequests ?? []).map((r) => r.request.url);

describe('crawl saveState (docs/bugs.md #2)', () => {
  it('should save the start URLs as pending and clear each one when its site finishes', async () => {
    serve();
    const { saves, persistence } = recordingPersistence();
    await Effect.runPromise(
      Effect.gen(function* () {
        const spider = yield* SpiderService;
        return yield* spider.crawl(['https://a.test/', 'https://b.test/'], Sink.drain, {
          saveState: { key, persistence },
        });
      }).pipe(Effect.provide(spiderLayer(true)))
    );
    expect(pending(saves[0])).toEqual(['https://a.test/', 'https://b.test/']);
    expect(pending(saves.at(-1))).toEqual([]);
    expect(saves.at(-1)?.totalProcessed).toBe(2);
  });
});

describe('resume (docs/bugs.md #1)', () => {
  it('should crawl the pending requests of the state that persistence holds', async () => {
    serve();
    const { saves, persistence } = recordingPersistence();
    const request = (url: string) =>
      new PriorityRequest({
        request: { url, depth: 0 },
        priority: 0,
        timestamp: new Date('2026-01-01T00:00:00Z'),
        fingerprint: `${url}:0`,
      });
    saves.push(
      new SpiderState({
        key,
        pendingRequests: [request('https://c.test/'), request('https://d.test/')],
        visitedFingerprints: ['https://done.test/:0'],
        totalProcessed: 1,
      })
    );
    const urls: string[] = [];
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const spider = yield* SpiderService;
        return yield* spider.resume(
          key,
          Sink.forEach((r: CrawlResult) =>
            Effect.sync(() => void urls.push(r._tag === 'ok' ? r.pageData.url : r.url))
          ),
          persistence
        );
      }).pipe(Effect.provide(spiderLayer(true)))
    );
    expect(urls.sort()).toEqual(['https://c.test/', 'https://d.test/']);
    expect(result).toMatchObject({ resumed: true, sessionId: 'resume-test', urlsProcessed: 2 });
    const last = saves.at(-1);
    expect(pending(last)).toEqual([]);
    expect(last?.visitedFingerprints).toEqual([
      'https://done.test/:0',
      'https://c.test/:0',
      'https://d.test/:0',
    ]);
    expect(last?.totalProcessed).toBe(3);
  });
});
