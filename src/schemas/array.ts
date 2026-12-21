import type { Faker } from "@faker-js/faker";
import * as v from "valibot";
import {
  makeBounds,
  pickAvoiding,
  reconcileBounds,
  tightenMax,
  tightenMin,
  type Bounds
} from "../utils/bounds.js";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { readNumber, readRequirement } from "../utils/readRequirement.js";
import { runAction } from "../utils/runAction.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { Schema, SchemaMaybeWithPipe, SyncSchema } from "../types.js";

/**
 * Generate a mock array for a Valibot array schema. Element generation is
 * recursive — `mockItem` is a callback into Valimock's primary `#mock`
 * dispatcher so element schemas route through the full pipeline.
 *
 * Supported actions: `length`, `min_length`, `max_length`, `not_length`, `empty`,
 * `non_empty`, `includes`, `excludes`, `every_item`, `some_item`, `check_items`,
 * `filter_items`, `sort_items`. Predicates are met by mocking items until one
 * passes, within a budget.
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
  forbiddenLengths: Set<number>;
  /** Predicates every item must pass. */
  itemChecks: ItemPredicate[];
  /** Predicates at least one item must pass. */
  someChecks: ItemPredicate[];
  sorts: Array<v.GenericPipeItem | v.GenericPipeItemAsync>;
}

/** The predicate shape every item action of Valibot takes. */
type ItemPredicate = (
  item: unknown,
  index: number,
  array: readonly unknown[]
) => unknown;

const DEFAULTS = { min: 1, max: 5 };
/** Cap on items thrown away while looking for ones the predicates accept, shared by the whole array. */
const ITEM_RETRY_BUDGET = 256;
/** Cap on rebuilding the array when the finished one fails a predicate that looks at its neighbours. */
const ARRAY_RETRY_BUDGET = 8;

const isPredicate = (value: unknown): value is ItemPredicate =>
  typeof value === `function`;

/** Collect an action's predicate, declining async ones. */
const addPredicate =
  (list: `itemChecks` | `someChecks`) =>
  (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): boolean => {
    const predicate =
      `operation` in action ? action.operation : readRequirement(action);
    if ((`async` in action && action.async) || !isPredicate(predicate)) {
      return false;
    }
    ctx[list].push(predicate);
    return true;
  };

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
  },
  not_length: (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const n = readNumber(action);
    if (n !== undefined) ctx.forbiddenLengths.add(n);
  },
  excludes: (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const excluded = [readRequirement(action)];
    ctx.itemChecks.push((item) => !excluded.includes(item));
  },
  every_item: addPredicate(`itemChecks`),
  check_items: addPredicate(`itemChecks`),
  filter_items: addPredicate(`itemChecks`),
  some_item: addPredicate(`someChecks`),
  sort_items: (
    ctx: ArrayContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    ctx.sorts.push(action);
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
    required: new Set(),
    forbiddenLengths: new Set(),
    itemChecks: [],
    someChecks: [],
    sorts: []
  };

  walkPipe(schema, ctx, handlers, (type, kind) =>
    options.onWarn?.(unhandledAction(`array`, type, kind))
  );

  const { bounds, itemChecks, sorts } = ctx;
  const required = [...ctx.required];
  const someChecks = ctx.someChecks.filter((check) => !required.some(check));
  const needed = required.length + someChecks.length;
  if (bounds.min < needed) tightenMin(bounds, needed);
  reconcileBounds(bounds);
  // When the bounds contradict each other the upper one wins; `failedActions` reports the rest.
  bounds.max = Math.max(0, bounds.max);
  bounds.min = Math.max(0, Math.min(bounds.min, bounds.max));

  const length = ctx.forceEmpty
    ? 0
    : pickAvoiding(
        bounds,
        ctx.forbiddenLengths,
        ctx.exactLength ?? options.faker
      );

  let budget = ITEM_RETRY_BUDGET;
  const mockPassing = (
    predicates: readonly ItemPredicate[],
    index: number,
    before: readonly unknown[]
  ): unknown => {
    let item = options.mockItem(schema.item);
    while (
      budget > 0 &&
      !predicates.every((passes) => passes(item, index, [...before, item]))
    ) {
      budget--;
      item = options.mockItem(schema.item);
    }
    return item;
  };

  const build = (): unknown[] => {
    // Required elements and items for `some_item` go to random positions; the item schema fills the others.
    const slots = new Map<number, { value: unknown } | ItemPredicate>();
    if (needed > 0) {
      const wanted = [...required.map((value) => ({ value })), ...someChecks];
      const positions = options.faker.helpers.arrayElements(
        Array.from({ length }, (_, i) => i),
        needed
      );
      for (const [i, position] of positions.entries()) {
        slots.set(position, wanted[i]);
      }
    }
    const result: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const slot = slots.get(i);
      if (typeof slot === `object`) result.push(slot.value);
      else {
        const predicates = slot ? [...itemChecks, slot] : itemChecks;
        result.push(mockPassing(predicates, i, result));
      }
    }
    // Valibot sorts in place.
    for (const sort of sorts) runAction(sort, result);
    return result;
  };

  let result = build();
  let failed = failedActions(schema, result, checks);
  if (itemChecks.length + someChecks.length > 0) {
    for (let i = 1; failed.length > 0 && i < ARRAY_RETRY_BUDGET; i++) {
      result = build();
      failed = failedActions(schema, result, checks);
    }
  }

  for (const value of required) {
    if (!itemAccepts(schema.item, value)) {
      options.onWarn?.(
        `array: includes(${String(value)}) requires an element the item schema rejects or replaces`
      );
    }
  }
  if (failed.length > 0) options.onWarn?.(unsatisfiedActions(`array`, failed));
  return result;
};
