import type * as v from "valibot";
import {
  countHandlers,
  makeCount,
  pickCount,
  type CountContext
} from "../utils/countHandlers.js";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { SchemaMaybeWithPipe } from "../types.js";

/**
 * Generate a mock tuple for a Valibot tuple schema. Each position in
 * `schema.items` is independently mocked via the recursive callback —
 * no shared constraint resolution since tuples are positional.
 *
 * The declared items fix the length, except that `looseTuple` and
 * `tupleWithRest` grow to reach a longer one. Actions on the content
 * (`includes`, `every_item`, ...) are met by mocking the tuple again.
 */
export interface GenerateTupleOptions {
  onWarn?: (message: string) => void;
  mockItem: (schema: v.GenericSchema | v.GenericSchemaAsync) => unknown;
}

export type TupleSchemaInput =
  | SchemaMaybeWithPipe<
      | v.TupleSchema<v.TupleItems, v.ErrorMessage<v.TupleIssue> | undefined>
      | v.TupleSchemaAsync<
          v.TupleItemsAsync,
          v.ErrorMessage<v.TupleIssue> | undefined
        >
    >
  | SchemaMaybeWithPipe<
      v.LooseTupleSchema<
        v.TupleItems,
        v.ErrorMessage<v.LooseTupleIssue> | undefined
      >
    >
  | SchemaMaybeWithPipe<
      v.TupleWithRestSchema<
        v.TupleItems,
        v.GenericSchema,
        v.ErrorMessage<v.TupleWithRestIssue> | undefined
      >
    >;

const TUPLE_RETRY_BUDGET = 64;

interface TupleContext extends CountContext {
  /** Set when an action depends on the items, so another attempt can pass it. */
  retry: boolean;
}

const retryContent = (
  ctx: TupleContext,
  action: v.GenericPipeItem | v.GenericPipeItemAsync
): boolean => {
  if (`async` in action && action.async) return false;
  ctx.retry = true;
  return true;
};

const handlers = {
  ...countHandlers(`length`),
  empty: (ctx: TupleContext): void => {
    ctx.bounds.max = 0;
  },
  non_empty: (ctx: TupleContext): void => {
    ctx.bounds.min = Math.max(ctx.bounds.min, 1);
  },
  includes: retryContent,
  excludes: retryContent,
  every_item: retryContent,
  some_item: retryContent,
  check_items: retryContent
};
const checks = checksFor(handlers);

export const generateTuple = (
  schema: TupleSchemaInput,
  options: GenerateTupleOptions
): unknown[] => {
  const ctx = walkPipe<TupleContext>(
    schema,
    { ...makeCount(), retry: false },
    handlers,
    (type, kind) => options.onWarn?.(unhandledAction(schema.type, type, kind))
  );
  const rest = schema.type === `tuple_with_rest` ? schema.rest : undefined;
  const isOpen = rest !== undefined || schema.type === `loose_tuple`;
  ctx.bounds.min = Math.max(ctx.bounds.min, schema.items.length);
  const length = isOpen
    ? pickCount(ctx, schema.items.length)
    : schema.items.length;

  for (let attempt = 1; ; attempt++) {
    const result = schema.items.map((item) => options.mockItem(item));
    // A loose tuple accepts anything past its items, `undefined` included.
    while (result.length < length) {
      result.push(rest ? options.mockItem(rest) : undefined);
    }
    const failed = failedActions(schema, result, checks);
    if (failed.length === 0) return result;
    if (!ctx.retry || attempt === TUPLE_RETRY_BUDGET) {
      options.onWarn?.(unsatisfiedActions(schema.type, failed));
      return result;
    }
  }
};
