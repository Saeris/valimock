import type * as v from "valibot";
import { countHandlers, makeCount, pickCount } from "../utils/countHandlers.js";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { Schema, SchemaMaybeWithPipe, SyncSchema } from "../types.js";

/**
 * Generate a mock Map for a Valibot map schema. The number of entries is
 * `entriesLength` (typically Valimock's `options.mapEntriesLength`), moved into
 * the range the `size` / `min_size` / `max_size` / `not_size` actions allow.
 *
 * Loops via `result.size` rather than a fixed iteration count so that
 * duplicate keys produced by the key schema don't undercount the result.
 * A retry budget guards against degenerate key schemas with too few distinct
 * outputs.
 */
export interface GenerateMapOptions {
  entriesLength: number;
  mockItem: (schema: v.GenericSchema | v.GenericSchemaAsync) => unknown;
  onWarn?: (message: string) => void;
}

export type MapSchemaInput = SchemaMaybeWithPipe<
  | v.MapSchema<SyncSchema, SyncSchema, v.ErrorMessage<v.MapIssue> | undefined>
  | v.MapSchemaAsync<Schema, Schema, v.ErrorMessage<v.MapIssue> | undefined>
>;

/** Cap on attempts to grow the result Map when duplicate keys collide. */
const ADD_RETRY_BUDGET = 256;

const handlers = countHandlers(`size`);
const checks = checksFor(handlers);

export const generateMap = (
  schema: MapSchemaInput,
  options: GenerateMapOptions
): Map<unknown, unknown> => {
  const ctx = walkPipe(schema, makeCount(), handlers, (type, kind) =>
    options.onWarn?.(unhandledAction(`map`, type, kind))
  );
  const targetSize = pickCount(ctx, options.entriesLength);

  const result = new Map<unknown, unknown>();
  let attempts = 0;
  while (result.size < targetSize && attempts < ADD_RETRY_BUDGET) {
    result.set(options.mockItem(schema.key), options.mockItem(schema.value));
    attempts++;
  }
  if (result.size < targetSize) {
    options.onWarn?.(
      `Map generation could not reach target size ${targetSize} within ${ADD_RETRY_BUDGET} attempts ` +
        `(key schema produces too few distinct values). Got size=${result.size}.`
    );
    return result;
  }
  const failed = failedActions(schema, result, checks);
  if (failed.length > 0) options.onWarn?.(unsatisfiedActions(`map`, failed));
  return result;
};
