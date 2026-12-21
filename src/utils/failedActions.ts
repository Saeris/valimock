import type * as v from "valibot";
import { holds } from "./runAction.js";
import { walkPipe } from "./walkPipe.js";

interface CheckContext {
  value: unknown;
  failed: string[];
}

type Checks = Record<
  string,
  (
    ctx: CheckContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ) => void
>;

const check: Checks[string] = (ctx, action) => {
  if (!holds(action, ctx.value)) ctx.failed.push(action.type);
};

/** The table `failedActions` walks a pipe with: the actions a generator handles, each checked with Valibot's own code. Build it once per generator. */
export const checksFor = (handlers: Record<string, unknown>): Checks =>
  Object.fromEntries(Object.keys(handlers).map((type) => [type, check]));

/** The types of the handled actions that `value` fails. Empty unless the pipe contradicts itself or generation ran out of attempts. */
export const failedActions = (
  schema: Parameters<typeof walkPipe>[0],
  value: unknown,
  checks: Checks
): string[] => walkPipe(schema, { value, failed: [] }, checks).failed;
