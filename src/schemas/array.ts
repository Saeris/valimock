import type { Faker } from "@faker-js/faker";
import * as v from "valibot";
import {
  makeBounds,
  reconcileBounds,
  tightenMax,
  tightenMin,
  type Bounds
} from "../utils/bounds.js";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { readNumber, readRequirement } from "../utils/readRequirement.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { Schema, SchemaMaybeWithPipe, SyncSchema } from "../types.js";

/**
 * Generate a mock array for a Valibot array schema. Element generation is
 * recursive — `mockItem` is a callback into Valimock's primary `#mock`
 * dispatcher so element schemas route through the full pipeline.
 *
 * Supported actions: `length`, `min_length`, `max_length`, `empty`, `non_empty`,
 * `includes`.
 */
export interface GenerateArrayOptions {
  faker: Faker;
  onWarn?: (message: string) => void;
  mockItem: (itemSchema: v.GenericSchema | v.GenericSchemaAsync) => unknown;
}

export type ArraySchemaInput = SchemaMaybeWithPipe<
  | v.ArraySchema<SyncSchema, v.ErrorMessage<v.ArrayIssue> | undefined>
  | v.ArraySchemaAsync<Schema, v.ErrorMessage<v.ArrayIssue> | undefined>
>;

interface ArrayContext {
  bounds: Bounds;
  exactLength: number | undefined;
  forceEmpty: boolean;
  /** Elements the array must contain, from `includes` actions. */
  required: Set<unknown>;
}

const DEFAULTS = { min: 1, max: 5 };

const handlers = {
  length: (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const n = readNumber(action);
    if (n !== undefined) ctx.exactLength = n;
  },
  min_length: (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const n = readNumber(action);
    if (n !== undefined) tightenMin(ctx.bounds, n);
  },
  max_length: (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const n = readNumber(action);
    if (n !== undefined) tightenMax(ctx.bounds, n);
  },
  empty: (ctx: ArrayContext): void => {
    ctx.forceEmpty = true;
  },
  non_empty: (ctx: ArrayContext): void => {
    if (!ctx.bounds.minSet || ctx.bounds.min < 1) tightenMin(ctx.bounds, 1);
  },
  includes: (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    ctx.required.add(readRequirement(action));
  }
};

const checks = checksFor(handlers);

/** Whether a parsed array can contain `required`: the item schema accepts it and hands back the same value. An object schema returns a new object, so an object requirement never survives. */
const itemAccepts = (item: Schema, required: unknown): boolean => {
  if (item.async) return true;
  const parsed = v.safeParse(item, required);
  return parsed.success && [parsed.output].includes(required);
};

export const generateArray = (
  schema: ArraySchemaInput,
  options: GenerateArrayOptions
): unknown[] => {
  const ctx: ArrayContext = {
    bounds: makeBounds(DEFAULTS),
    exactLength: undefined,
    forceEmpty: false,
    required: new Set()
  };

  walkPipe(schema, ctx, handlers, (type, kind) =>
    options.onWarn?.(unhandledAction(`array`, type, kind))
  );

  const { bounds, required } = ctx;
  if (bounds.min < required.size) tightenMin(bounds, required.size);
  reconcileBounds(bounds);
  // When the bounds contradict each other the upper one wins; `failedActions` reports the rest.
  bounds.max = Math.max(0, bounds.max);
  bounds.min = Math.max(0, Math.min(bounds.min, bounds.max));

  const length = ctx.forceEmpty
    ? 0
    : (ctx.exactLength ??
      options.faker.number.int({ min: bounds.min, max: bounds.max }));

  // Required elements go to random positions; the item schema fills the others.
  const slots = new Map<number, unknown>();
  if (required.size > 0) {
    const values = [...required];
    const positions = options.faker.helpers.arrayElements(
      Array.from({ length }, (_, i) => i),
      values.length
    );
    for (const [i, position] of positions.entries()) {
      slots.set(position, values[i]);
    }
  }
  const result = Array.from({ length }, (_, i) =>
    slots.has(i) ? slots.get(i) : options.mockItem(schema.item)
  );

  for (const value of required) {
    if (!itemAccepts(schema.item, value)) {
      options.onWarn?.(
        `array: includes(${String(value)}) requires an element the item schema rejects or replaces`
      );
    }
  }
  const failed = failedActions(schema, result, checks);
  if (failed.length > 0) options.onWarn?.(unsatisfiedActions(`array`, failed));
  return result;
};
