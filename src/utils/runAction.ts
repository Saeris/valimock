import type * as v from "valibot";

/** The part of a sync pipe action's `~run` that `runAction` relies on. */
type SyncRun = (
  dataset: { typed: true; value: unknown },
  config: object
) => { value: unknown; issues?: unknown };

/**
 * Run a synchronous Valibot pipe action on a value the way a pipe would, so Valimock applies a transformation or checks a validation with Valibot's own logic rather than a copy of it. Returns the action's output and whether it added an issue, or `undefined` for async actions and for Valibot versions whose actions have no `~run`.
 */
export const runAction = (
  action: v.GenericPipeItem | v.GenericPipeItemAsync,
  value: unknown
): { value: unknown; ok: boolean } | undefined => {
  if ((`async` in action && action.async) || !(`~run` in action)) {
    return undefined;
  }
  // Sync validation and transformation actions take a typed dataset and return it, with `issues` added on failure.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
  const run = action[`~run`] as SyncRun;
  const dataset = run.call(action, { typed: true, value }, {});
  return { value: dataset.value, ok: dataset.issues === undefined };
};

/** Whether `value` passes a validation, or comes back unchanged from a transformation. Actions `runAction` cannot run count as holding. */
export const holds = (
  action: v.GenericPipeItem | v.GenericPipeItemAsync,
  value: unknown
): boolean => {
  // Array transformations such as `sortItems` work in place, so they get a copy.
  const result = runAction(action, Array.isArray(value) ? [...value] : value);
  if (!result) return true;
  if (!result.ok) return false;
  if (Array.isArray(value) && Array.isArray(result.value)) {
    const output: unknown[] = result.value;
    return (
      output.length === value.length &&
      output.every((item, i) => Object.is(item, value[i]))
    );
  }
  if (value instanceof Date && result.value instanceof Date) {
    return value.getTime() === result.value.getTime();
  }
  return Object.is(result.value, value);
};
