import type { Faker } from "@faker-js/faker";
import type * as v from "valibot";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { readArray, readDate } from "../utils/readRequirement.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { SchemaMaybeWithPipe } from "../types.js";

/**
 * Generate a mock Date for a Valibot date schema. Handles `value`, `values`,
 * `not_value`, `not_values`, `min_value`, `max_value`, `gt_value`, `lt_value`,
 * `to_min_value`, `to_max_value`.
 */
export interface GenerateDateOptions {
  faker: Faker;
  onWarn?: (message: string) => void;
}

export type DateSchemaInput = SchemaMaybeWithPipe<
  v.DateSchema<v.ErrorMessage<v.DateIssue> | undefined>
>;

interface DateContext {
  exactValue: Date | undefined;
  min: Date | undefined;
  max: Date | undefined;
  allowedValues: readonly Date[] | undefined;
  /** Timestamps from `not_value` / `not_values`. */
  forbidden: Set<number>;
}

const DATE_RETRY_BUDGET = 16;

const isDate = (value: unknown): value is Date => value instanceof Date;

/** Raise the lower bound to the action's date, plus `offset` milliseconds for an exclusive bound. The latest one wins. */
const setMin =
  (offset: number) =>
  (
    ctx: DateContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const d = readDate(action);
    if (!d) return;
    const min = new Date(d.getTime() + offset);
    if (!ctx.min || min > ctx.min) ctx.min = min;
  };

/** Lower the upper bound to the action's date, minus `offset` milliseconds for an exclusive bound. The earliest one wins. */
const setMax =
  (offset: number) =>
  (
    ctx: DateContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const d = readDate(action);
    if (!d) return;
    const max = new Date(d.getTime() - offset);
    if (!ctx.max || max < ctx.max) ctx.max = max;
  };

const handlers = {
  value: (
    ctx: DateContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const d = readDate(action);
    if (d) ctx.exactValue = d;
  },
  values: (
    ctx: DateContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const allowed = readArray(action, isDate);
    if (allowed) ctx.allowedValues = allowed;
  },
  not_value: (
    ctx: DateContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    const d = readDate(action);
    if (d) ctx.forbidden.add(d.getTime());
  },
  not_values: (
    ctx: DateContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    for (const d of readArray(action, isDate) ?? []) {
      ctx.forbidden.add(d.getTime());
    }
  },
  min_value: setMin(0),
  max_value: setMax(0),
  gt_value: setMin(1),
  lt_value: setMax(1),
  // Clamping leaves a value alone when it is already in range.
  to_min_value: setMin(0),
  to_max_value: setMax(0),
  // Converting a date to a date copies it.
  to_date: (): void => {}
};

const checks = checksFor(handlers);

const pickInRange = ({ min, max }: DateContext, faker: Faker): Date => {
  if (min && max) {
    // Faker adds a fraction to a timestamp before flooring it, and at that magnitude the sum can round up to one past `max`.
    const date = faker.date.between({ from: min, to: max });
    return date > max ? max : date;
  }
  if (min) return faker.date.soon({ refDate: min });
  if (max) return faker.date.recent({ refDate: max });
  return faker.date.soon();
};

/** Pick again when the date is forbidden. */
const pickAllowed = (ctx: DateContext, faker: Faker): Date => {
  let date = pickInRange(ctx, faker);
  for (
    let attempt = 1;
    ctx.forbidden.has(date.getTime()) && attempt < DATE_RETRY_BUDGET;
    attempt++
  ) {
    date = pickInRange(ctx, faker);
  }
  return date;
};

export const generateDate = (
  schema: DateSchemaInput,
  options: GenerateDateOptions
): Date => {
  const ctx: DateContext = {
    exactValue: undefined,
    min: undefined,
    max: undefined,
    allowedValues: undefined,
    forbidden: new Set()
  };
  walkPipe(schema, ctx, handlers, (type, kind) =>
    options.onWarn?.(unhandledAction(`date`, type, kind))
  );

  const passing = ctx.allowedValues?.filter(
    (value) => failedActions(schema, value, checks).length === 0
  );
  const choices = passing?.length ? passing : ctx.allowedValues;
  const result =
    ctx.exactValue ??
    (choices
      ? options.faker.helpers.arrayElement(choices)
      : pickAllowed(ctx, options.faker));

  const failed = failedActions(schema, result, checks);
  if (failed.length > 0) options.onWarn?.(unsatisfiedActions(`date`, failed));
  return result;
};
