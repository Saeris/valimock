import type { Faker } from "@faker-js/faker";
import type * as v from "valibot";
import { holds } from "../utils/runAction.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { SchemaMaybeWithPipe } from "../types.js";

/**
 * Generate a mock for a schema with a short list of possible values: `boolean`,
 * `enum` and `picklist`. Each action narrows the list with Valibot's own code,
 * so even a `check` predicate is satisfied when any value passes it.
 */
export interface GenerateChoiceOptions<T> {
  faker: Faker;
  onWarn?: (message: string) => void;
  choices: readonly T[];
}

interface ChoiceContext {
  choices: readonly unknown[];
  failed: string[];
}

const narrow = (
  ctx: ChoiceContext,
  action: v.GenericPipeItem | v.GenericPipeItemAsync
): boolean => {
  if (`async` in action && action.async) return false;
  const passing = ctx.choices.filter((choice) => holds(action, choice));
  if (passing.length > 0) ctx.choices = passing;
  else ctx.failed.push(action.type);
  return true;
};

const handlers = {
  value: narrow,
  values: narrow,
  not_value: narrow,
  not_values: narrow,
  min_value: narrow,
  max_value: narrow,
  gt_value: narrow,
  lt_value: narrow,
  check: narrow,
  guard: narrow,
  to_min_value: narrow,
  to_max_value: narrow,
  to_boolean: narrow,
  to_number: narrow,
  to_string: narrow
};

export const generateChoice = <T>(
  schema: SchemaMaybeWithPipe<v.GenericSchema>,
  options: GenerateChoiceOptions<T>
): T => {
  const ctx = walkPipe<ChoiceContext>(
    schema,
    { choices: options.choices, failed: [] },
    handlers,
    (type, kind) => options.onWarn?.(unhandledAction(schema.type, type, kind))
  );
  if (ctx.failed.length > 0) {
    options.onWarn?.(unsatisfiedActions(schema.type, ctx.failed));
  }
  // `narrow` only ever filters `options.choices`.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
  return options.faker.helpers.arrayElement(ctx.choices as readonly T[]);
};
