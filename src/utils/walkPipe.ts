import type * as v from "valibot";

/** Transformations that return their input as it is and only change its static type. */
const TYPE_ONLY = new Set([`brand`, `flavor`, `readonly`]);

/**
 * Iterate over the actions in a Valibot schema's pipe, dispatching each to its
 * handler by `action.type`. Unknown validations and transformations trigger
 * `onUnknown(type, kind)` so callers can surface diagnostics: either can make
 * `parse` reject or replace the mock. Metadata and type-only transformations
 * cannot. The leading `schema` pipe item is always skipped.
 *
 * Nested pipes are flattened: `v.pipe(v.pipe(v.number(), v.integer()),
 * v.maxValue(10))` is a valid Valibot schema whose inner pipe carries the
 * `integer` action, so the walk descends into any pipe item that is itself
 * a piped schema. Actions are still visited in the order Valibot runs them.
 *
 * A handler returns `false` for an action it cannot honor after all, such as an
 * async predicate, which is then reported like an unknown one.
 *
 * The dispatch order matches Valibot's own action order on the pipe, which
 * matters when later actions narrow or override earlier ones (e.g. `length`
 * coming after `minLength`).
 */
export const walkPipe = <Ctx>(
  schema: { pipe?: ReadonlyArray<v.GenericPipeItem | v.GenericPipeItemAsync> },
  ctx: Ctx,
  handlers: Record<
    string,
    (ctx: Ctx, action: v.GenericPipeItem | v.GenericPipeItemAsync) => unknown
  >,
  onUnknown?: (type: string, kind: string) => void
): Ctx => {
  const visit = (
    pipe: ReadonlyArray<v.GenericPipeItem | v.GenericPipeItemAsync>
  ): void => {
    for (const action of pipe) {
      if (action.kind === `schema`) {
        if (`pipe` in action && Array.isArray(action.pipe)) {
          visit(action.pipe as typeof pipe);
        }
        continue;
      }
      const handled =
        action.type in handlers && handlers[action.type](ctx, action) !== false;
      if (
        !handled &&
        action.kind !== `metadata` &&
        !TYPE_ONLY.has(action.type)
      ) {
        onUnknown?.(action.type, action.kind);
      }
    }
  };
  visit(schema.pipe ?? []);
  return ctx;
};
