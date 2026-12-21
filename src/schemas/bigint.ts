import type { Faker } from "@faker-js/faker";
import type * as v from "valibot";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { readArray, readBigint } from "../utils/readRequirement.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { SchemaMaybeWithPipe } from "../types.js";

/**
 * Generate a mock bigint for a Valibot bigint schema. Handles `value`,
 * `values`, `not_value`, `not_values`, `min_value`, `max_value`, `gt_value`,
 * `lt_value`, `multiple_of`, `to_min_value`, `to_max_value`.
 */
export interface GenerateBigintOptions {
  faker: Faker;
  onWarn?: (message: string) => void;
}

export type BigintSchemaInput = SchemaMaybeWithPipe<
  v.BigintSchema<v.ErrorMessage<v.BigintIssue> | undefined>
>;

interface BigintContext {
  exactValue: bigint | undefined;
  allowedValues: readonly bigint[] | undefined;
  min: bigint | undefined;
  max: bigint | undefined;
  forbidden: Set<bigint>;
  multipleOf: bigint;
}

/** How far a range with one open end reaches, as in Faker's own default. */
const SPAN = 999_999_999_999_999n;

const setMin = (
  ctx: BigintContext,
  action: v.GenericPipeItem | v.GenericPipeItemAsync
): void => {
  const b = readBigint(action);
  if (b !== undefined && (ctx.min === undefined || b > ctx.min)) ctx.min = b;
};

const setMax = (
  ctx: BigintContext,
  action: v.GenericPipeItem | v.GenericPipeItemAsync
): void => {
  const b = readBigint(action);
  if (b !== undefined && (ctx.max === undefined || b < ctx.max)) ctx.max = b;
};

const handlers = {
  value: (
    ctx: BigintContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const b = readBigint(action);
    if (b !== undefined) ctx.exactValue = b;
  },
  values: (
    ctx: BigintContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const allowed = readArray(
      action,
      (x): x is bigint => typeof x === `bigint`
    );
    if (allowed) ctx.allowedValues = allowed;
  },
  not_value: (
    ctx: BigintContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const b = readBigint(action);
    if (b !== undefined) ctx.forbidden.add(b);
  },
  not_values: (
    ctx: BigintContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const values = readArray(action, (x): x is bigint => typeof x === `bigint`);
    for (const b of values ?? []) ctx.forbidden.add(b);
  },
  multiple_of: (
    ctx: BigintContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const b = readBigint(action);
    if (b !== undefined && b !== 0n) ctx.multipleOf = b < 0n ? -b : b;
  },
  min_value: setMin,
  max_value: setMax,
  // Clamping leaves a value alone when it is already in range.
  to_min_value: setMin,
  to_max_value: setMax,
  gt_value: (
    ctx: BigintContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const b = readBigint(action);
    if (b !== undefined) {
      const next = b + 1n;
      ctx.min = ctx.min === undefined ? next : ctx.min > next ? ctx.min : next;
    }
  },
  lt_value: (
    ctx: BigintContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const b = readBigint(action);
    if (b !== undefined) {
      const next = b - 1n;
      ctx.max = ctx.max === undefined ? next : ctx.max < next ? ctx.max : next;
    }
  },
  // Converting a bigint to a bigint changes nothing.
  to_bigint: (): void => {}
};

const checks = checksFor(handlers);

/** Pick a multiple of `ctx.multipleOf` in range, stepping past forbidden values. */
const pickInRange = (ctx: BigintContext, faker: Faker): bigint => {
  const { forbidden, multipleOf: factor } = ctx;
  const min =
    ctx.min ?? (ctx.max !== undefined && ctx.max < 0n ? ctx.max - SPAN : 0n);
  const max = ctx.max ?? min + SPAN;
  // Bigint division truncates toward zero, so round the lower bound up and the upper bound down by hand.
  const lo = min / factor + (min > 0n && min % factor !== 0n ? 1n : 0n);
  const hi = max / factor - (max < 0n && max % factor !== 0n ? 1n : 0n);
  if (lo > hi) return min;
  let k = faker.number.bigInt({ min: lo, max: hi });
  for (let i = 0; i < forbidden.size && forbidden.has(k * factor); i++) {
    k = k === hi ? lo : k + 1n;
  }
  return k * factor;
};

export const generateBigint = (
  schema: BigintSchemaInput,
  options: GenerateBigintOptions
): bigint => {
  const ctx: BigintContext = {
    exactValue: undefined,
    allowedValues: undefined,
    min: undefined,
    max: undefined,
    forbidden: new Set(),
    multipleOf: 1n
  };
  walkPipe(schema, ctx, handlers, (type, kind) =>
    options.onWarn?.(unhandledAction(`bigint`, type, kind))
  );

  const passing = ctx.allowedValues?.filter(
    (value) => failedActions(schema, value, checks).length === 0
  );
  const choices = passing?.length ? passing : ctx.allowedValues;
  const result =
    ctx.exactValue ??
    (choices
      ? options.faker.helpers.arrayElement(choices)
      : pickInRange(ctx, options.faker));

  const failed = failedActions(schema, result, checks);
  if (failed.length > 0) options.onWarn?.(unsatisfiedActions(`bigint`, failed));
  return result;
};
