import type * as v from "valibot";
import { countHandlers, makeCount, pickCount } from "../utils/countHandlers.js";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { Schema, SchemaMaybeWithPipe } from "../types.js";

/**
 * Generate a mock record for a Valibot record schema. Both the key schema and
 * value schema are recursively mocked. The number of entries is `entriesLength`
 * (typically Valimock's `options.recordKeysLength`), moved into the range the
 * `entries` / `min_entries` / `max_entries` / `not_entries` actions allow.
 *
 * Note: without a pipe, duplicate keys leave the record with fewer entries than
 * requested (later writes overwrite earlier ones). With one, generation goes on
 * until the count is reached or the retry budget runs out.
 */
export interface GenerateRecordOptions {
  entriesLength: number;
  onWarn?: (message: string) => void;
  mockItem: (schema: v.GenericSchema | v.GenericSchemaAsync) => unknown;
}

export type RecordSchemaInput<
  Key extends v.BaseSchema<
    string,
    number | string | symbol,
    v.BaseIssue<unknown>
  > = v.BaseSchema<string, number | string | symbol, v.BaseIssue<unknown>>,
  Value extends Schema = Schema
> = Value extends v.GenericSchema
  ? SchemaMaybeWithPipe<
      v.RecordSchema<Key, Value, v.ErrorMessage<v.RecordIssue> | undefined>
    >
  : SchemaMaybeWithPipe<
      v.RecordSchemaAsync<Key, Value, v.ErrorMessage<v.RecordIssue> | undefined>
    >;

/** Cap on attempts to reach a count the pipe asks for when duplicate keys collide. */
const ADD_RETRY_BUDGET = 256;

const handlers = countHandlers(`entries`);
const checks = checksFor(handlers);

export const generateRecord = (
  schema: RecordSchemaInput,
  options: GenerateRecordOptions
): Record<number | string | symbol, unknown> => {
  const ctx = walkPipe(schema, makeCount(), handlers, (type, kind) =>
    options.onWarn?.(unhandledAction(`record`, type, kind))
  );
  const target = pickCount(ctx, options.entriesLength);
  const budget = `pipe` in schema ? ADD_RETRY_BUDGET : target;

  const result: Record<number | string | symbol, unknown> = {};
  for (let i = 0; i < budget && Object.keys(result).length < target; i++) {
    const key = options.mockItem(schema.key);
    // A record key schema mocks to a property key by definition; guard at
    // runtime so the index access needs no assertion (and a misbehaving key
    // schema is skipped rather than producing an invalid key).
    if (
      typeof key !== `number` &&
      typeof key !== `string` &&
      typeof key !== `symbol`
    ) {
      continue;
    }
    result[key] = options.mockItem(schema.value);
  }
  const failed = failedActions(schema, result, checks);
  if (failed.length > 0) options.onWarn?.(unsatisfiedActions(`record`, failed));
  return result;
};
