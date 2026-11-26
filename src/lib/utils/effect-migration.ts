/**
 * Effect Migration Utilities
 * Helper functions for migrating to idiomatic Effect patterns
 */

import { Option, Effect, Schema } from 'effect';

/**
 * Safely parse JSON with typed error handling
 */
export const safeJsonParse = <E>(
  data: string,
  onError: (error: unknown) => E
) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(data).pipe(
    Effect.mapError(onError)
  );

/**
 * Convert a nullable value to an Option inside an Effect.
 *
 * The result is always an Effect. When `logContext` is given and the value is
 * absent, it also writes a debug log naming that context.
 */
export const toOption = <T>(
  value: T | null | undefined,
  logContext?: string
): Effect.Effect<Option.Option<T>> => {
  const result = Option.fromNullishOr(value);

  if (logContext && Option.isNone(result)) {
    return Effect.logDebug(`[Migration] Null value encountered: ${logContext}`).pipe(
      Effect.map(() => result)
    );
  }

  return Effect.succeed(result);
};

/**
 * Helper for migrating Promise-based functions to Effect
 */
export const fromPromise = <A, E>(
  promise: () => Promise<A>,
  onError: (error: unknown) => E
) =>
  Effect.tryPromise({
    try: promise,
    catch: onError
  });

/**
 * Run each resource's cleanup and collect every outcome instead of stopping at
 * the first failure.
 *
 * The cleanups run one after another (`Effect.all` with its default
 * sequential concurrency), and the result holds one `Result` per resource.
 */
export const cleanupResources = <E>(
  resources: Array<{
    id: string;
    cleanup: () => Promise<void>;
    onError: (id: string, error: unknown) => E;
  }>
) =>
  Effect.all(
    resources.map(({ id, cleanup, onError }) =>
      Effect.tryPromise({
        try: cleanup,
        catch: (error) => onError(id, error)
      })
    ),
    { mode: 'result' }
  );

/**
 * Pattern matching helper for Option migration
 */
export const matchOption = <A, B>(
  option: Option.Option<A>,
  onNone: () => B,
  onSome: (value: A) => B
): B => Option.match(option, { onNone, onSome });
