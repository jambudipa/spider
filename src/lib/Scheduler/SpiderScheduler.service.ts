import {
  Context,
  DateTime,
  Effect,
  Layer,
  MutableHashMap,
  Option,
  Queue,
  Schema,
} from 'effect';
import { CrawlTask } from '../Spider/Spider.service.js';
import { ConfigurationError } from '../errors/effect-errors.js';
import { SpiderConfig } from '../Config/SpiderConfig.service.js';

/**
 * Unique identifier for a spider crawling session.
 *
 * Used to identify and restore specific crawl sessions when using
 * persistent storage. Each crawl session should have a unique key.
 *
 * @group Data Types
 * @public
 */
export class SpiderStateKey extends Schema.Class<SpiderStateKey>(
  'SpiderStateKey'
)({
  /** Unique identifier for the session */
  id: Schema.String,
  /** When the session was created */
  timestamp: Schema.Date,
  /** Human-readable name for the session */
  name: Schema.String,
}) {}

/**
 * A crawl request with priority and metadata for scheduling.
 *
 * `dequeue` returns the highest `priority` first; requests of equal priority
 * leave in the order they were enqueued. A restored queue keeps the same order.
 *
 * @group Data Types
 * @public
 */
export class PriorityRequest extends Schema.Class<PriorityRequest>(
  'PriorityRequest'
)({
  /** The crawl task containing URL and depth information */
  request: Schema.Struct({
    url: Schema.String,
    depth: Schema.Number,
    fromUrl: Schema.optional(Schema.String),
  }),
  /** Priority level; read only when restoring saved state (higher first) */
  priority: Schema.Number,
  /** When this request was created */
  timestamp: Schema.Date,
  /** Unique fingerprint for deduplication */
  fingerprint: Schema.String,
}) {}

/**
 * Complete state snapshot of a spider crawling session.
 *
 * This contains all information needed to resume a crawl session,
 * including pending requests, visited URLs, and progress counters.
 *
 * @group Data Types
 * @public
 */
export class SpiderState extends Schema.Class<SpiderState>('SpiderState')({
  /** The state key identifying this session */
  key: SpiderStateKey,
  /** All requests waiting to be processed */
  pendingRequests: Schema.Array(PriorityRequest),
  /** Fingerprints of URLs already visited (for deduplication) */
  visitedFingerprints: Schema.Array(Schema.String),
  /** Total number of requests processed so far */
  totalProcessed: Schema.Number,
}) {}

/**
 * Generic interface for persisting spider state.
 *
 * Implementations can use any storage backend (filesystem, database, etc.)
 * to save and restore crawling sessions. All operations are Effect-based
 * for composability and error handling.
 *
 * @example
 * ```typescript
 * class FilePersistence implements StatePersistence {
 *   saveState = (key: SpiderStateKey, state: SpiderState) =>
 *     Effect.tryPromise(() => fs.writeFile(key.id + '.json', JSON.stringify(state)))
 *
 *   loadState = (key: SpiderStateKey) =>
 *     Effect.tryPromise(() => fs.readFile(key.id + '.json').then(JSON.parse))
 *
 *   deleteState = (key: SpiderStateKey) =>
 *     Effect.tryPromise(() => fs.unlink(key.id + '.json'))
 * }
 * ```
 *
 * @group Interfaces
 * @public
 */
export interface StatePersistence {
  /** Saves the complete spider state to persistent storage */
  saveState: (
    _key: SpiderStateKey,
    _state: SpiderState
  ) => Effect.Effect<void, Error>;
  /** Loads spider state from persistent storage, returns Option.none if not found */
  loadState: (
    _key: SpiderStateKey
  ) => Effect.Effect<Option.Option<SpiderState>, Error>;
  /** Deletes spider state from persistent storage */
  deleteState: (_key: SpiderStateKey) => Effect.Effect<void, Error>;
}

/**
 * Manages request scheduling, prioritization, and state persistence for web crawling.
 *
 * The SpiderSchedulerService provides a priority request queue with optional
 * persistence capabilities. It handles:
 * - Request deduplication via fingerprinting
 * - Highest-priority-first scheduling, first-in, first-out within a priority
 * - State persistence for resumable crawling
 * - Atomic state operations
 *
 * @example
 * ```typescript
 * const program = Effect.gen(function* () {
 *   const scheduler = yield* SpiderSchedulerService;
 *
 *   // Configure persistence
 *   const persistence = new FilePersistence('./state');
 *   const stateKey = new SpiderStateKey({
 *     id: 'my-crawl',
 *     timestamp: new Date(),
 *     name: 'Example Crawl'
 *   });
 *
 *   yield* scheduler.configurePersistence(persistence, stateKey);
 *
 *   // Queue requests
 *   yield* scheduler.enqueue({ url: 'https://example.com', depth: 0 }, 10);
 *   yield* scheduler.enqueue({ url: 'https://example.com/about', depth: 1 }, 5);
 *
 *   // Process requests
 *   const request = yield* scheduler.dequeue();
 *   console.log(`Processing: ${request.request.url}`);
 * });
 * ```
 *
 * @group Services
 * @public
 */
export class SpiderSchedulerService extends Context.Service<SpiderSchedulerService>()(
  '@jambudipa/spiderSchedulerService',
  {
    make: Effect.gen(function* () {
      const config = yield* SpiderConfig;
      const shouldNormalizeUrls =
        yield* config.shouldNormalizeUrlsForDeduplication();

      // `pending` is the queue itself, kept sorted highest priority first and
      // FIFO within a priority. `ready` holds one token per pending request
      // so `dequeue` can block on an empty queue.
      // ponytail: O(n) insert; a heap if queues grow past ~10k requests.
      const ready = yield* Queue.unbounded<true>();
      const seenFingerprints = MutableHashMap.empty<string, boolean>();
      const pendingRequestsForPersistence: PriorityRequest[] = [];
      const insertByPriority = (request: PriorityRequest) => {
        const at = pendingRequestsForPersistence.findIndex(
          (r) => r.priority < request.priority
        );
        if (at === -1) pendingRequestsForPersistence.push(request);
        else pendingRequestsForPersistence.splice(at, 0, request);
      };
      let totalProcessed = 0;
      let persistenceLayer: Option.Option<StatePersistence> = Option.none();
      let currentStateKey: Option.Option<SpiderStateKey> = Option.none();

      /**
       * Normalizes a URL for consistent deduplication.
       *
       * @param url - The URL to normalize
       * @returns The normalized URL string
       * @internal
       */
      const normalizeUrl = (url: string): string => {
        if (!shouldNormalizeUrls) {
          return url;
        }

        return Option.match(Option.liftThrowable(() => new URL(url))(), {
          onNone: () => url,
          onSome: (parsed) => {
            // Normalize pathname: remove multiple consecutive slashes and trailing slashes
            let normalizedPath = parsed.pathname
              .replace(/\/+/g, '/') // Replace multiple slashes with single slash
              .replace(/\/$/, ''); // Remove trailing slash

            // Keep root path as '/'
            if (normalizedPath === '') {
              normalizedPath = '/';
            }

            // Remove default ports
            let port = parsed.port;
            if (
              (parsed.protocol === 'http:' && parsed.port === '80') ||
              (parsed.protocol === 'https:' && parsed.port === '443')
            ) {
              port = '';
            }

            // Sort query parameters alphabetically
            let search = parsed.search;
            if (parsed.search) {
              const params = new URLSearchParams(parsed.search);
              const sortedParams = new URLSearchParams();
              Array.from(params.keys())
                .sort()
                .forEach((key) => {
                  params.getAll(key).forEach((value) => {
                    sortedParams.append(key, value);
                  });
                });
              const sortedStr = sortedParams.toString();
              search = sortedStr ? `?${sortedStr}` : '';
            }

            // Build normalized URL from parts (no mutation of URL object)
            const auth = parsed.username
              ? `${parsed.username}${parsed.password ? ':' + parsed.password : ''}@`
              : '';
            const portStr = port ? `:${port}` : '';
            return `${parsed.protocol}//${auth}${parsed.hostname}${portStr}${normalizedPath}${search}`;
          },
        });
      };

      /**
       * Generates a unique fingerprint for request deduplication.
       *
       * @param request - The crawl task to fingerprint
       * @returns A unique string identifying this request
       * @internal
       */
      const generateFingerprint = (request: CrawlTask): string => {
        // Create a unique fingerprint for the request with normalized URL
        const normalizedUrl = normalizeUrl(request.url);
        return `${normalizedUrl}:${request.depth}`;
      };

      const createPriorityRequest = (
        request: CrawlTask,
        priority: number
      ): PriorityRequest =>
        new PriorityRequest({
          request,
          priority,
          timestamp: DateTime.toDate(DateTime.nowUnsafe()),
          fingerprint: generateFingerprint(request),
        });

      const persistState = (): Effect.Effect<void, Error> =>
        Effect.gen(function* () {
          if (
            Option.isNone(persistenceLayer) ||
            Option.isNone(currentStateKey)
          ) {
            return;
          }

          const stateKey = currentStateKey.value;
          const persistence = persistenceLayer.value;

          const state = new SpiderState({
            key: stateKey,
            pendingRequests: [...pendingRequestsForPersistence],
            visitedFingerprints: Array.from(
              MutableHashMap.keys(seenFingerprints)
            ),
            totalProcessed,
          });

          yield* persistence.saveState(stateKey, state);
        });

      const restoreFromStateImpl = (
        state: SpiderState
      ): Effect.Effect<void, Error> =>
        Effect.gen(function* () {
          // Clear current state
          const currentSize = yield* Queue.size(ready);
          for (let i = 0; i < currentSize; i++) {
            yield* Queue.take(ready).pipe(Effect.ignore);
          }
          MutableHashMap.clear(seenFingerprints);
          pendingRequestsForPersistence.length = 0; // Clear persistence array

          // Restore fingerprints
          state.visitedFingerprints.forEach((fp) => {
            MutableHashMap.set(seenFingerprints, fp, true);
          });

          // Restore queue (sort by priority, highest first)
          const sortedRequests = [...state.pendingRequests].sort(
            (a, b) => b.priority - a.priority
          );
          pendingRequestsForPersistence.push(...sortedRequests);
          yield* Effect.forEach(sortedRequests, () => Queue.offer(ready, true));

          totalProcessed = state.totalProcessed;
          currentStateKey = Option.some(state.key);
        });

      return {
        // Configure persistence layer for resumable scraping
        configurePersistence: (
          persistence: StatePersistence,
          stateKey: SpiderStateKey
        ) =>
          Effect.sync(() => {
            persistenceLayer = Option.some(persistence);
            currentStateKey = Option.some(stateKey);
          }),

        // Remove persistence configuration
        clearPersistence: () =>
          Effect.sync(() => {
            persistenceLayer = Option.none();
            currentStateKey = Option.none();
          }),

        // Enqueue a request with priority
        enqueue: (request: CrawlTask, priority = 0) =>
          Effect.gen(function* () {
            const fingerprint = generateFingerprint(request);

            if (MutableHashMap.has(seenFingerprints, fingerprint)) {
              return false; // Already seen
            }

            MutableHashMap.set(seenFingerprints, fingerprint, true);
            const priorityRequest = createPriorityRequest(request, priority);

            insertByPriority(priorityRequest);
            yield* Queue.offer(ready, true);

            // Persist if persistence layer is configured
            if (
              Option.isSome(persistenceLayer) &&
              Option.isSome(currentStateKey)
            ) {
              yield* persistState();
            }

            return true;
          }),

        // Dequeue highest priority request
        dequeue: () =>
          Effect.gen(function* () {
            yield* Queue.take(ready);
            // A token is offered only after its request is inserted, so the
            // array is non-empty here.
            const request = pendingRequestsForPersistence.shift()!;
            totalProcessed++;

            // Persist state after processing if persistence layer is configured
            if (
              Option.isSome(persistenceLayer) &&
              Option.isSome(currentStateKey)
            ) {
              yield* persistState();
            }

            return request;
          }),

        // Get queue size
        size: () => Queue.size(ready),

        // Check if queue is empty
        isEmpty: () =>
          Queue.size(ready).pipe(Effect.map((size) => size === 0)),

        // Get current state for persistence
        getState: () =>
          Effect.gen(function* () {
            if (Option.isNone(currentStateKey)) {
              return yield* new ConfigurationError({
                message: 'No state key configured',
                details: 'State key is required for persistence operations',
              });
            }

            return new SpiderState({
              key: currentStateKey.value,
              pendingRequests: [...pendingRequestsForPersistence],
              visitedFingerprints: Array.from(
                MutableHashMap.keys(seenFingerprints)
              ),
              totalProcessed,
            });
          }),

        // Restore from state
        restoreFromState: restoreFromStateImpl,

        // Generic restore method that can work with any persistence implementation
        restore: (persistence: StatePersistence, stateKey: SpiderStateKey) =>
          Effect.gen(function* () {
            const stateOption = yield* persistence.loadState(stateKey);
            if (Option.isSome(stateOption)) {
              persistenceLayer = Option.some(persistence);
              yield* restoreFromStateImpl(stateOption.value);
              return true;
            }
            return false;
          }),
      };
    }),
  }
) {
  /**
   * Builds the scheduler from the caller's `SpiderConfig`.
   *
   * Provide `SpiderConfig.layer` or `SpiderConfig.layerWith` below this
   * layer; its URL normalisation setting decides how fingerprints are built.
   */
  static readonly layer = Layer.effect(
    SpiderSchedulerService,
    SpiderSchedulerService.make
  );
}
