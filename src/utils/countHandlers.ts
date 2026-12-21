import type * as v from "valibot";
import {
  makeBounds,
  pickAvoiding,
  tightenMax,
  tightenMin,
  type Bounds
} from "./bounds.js";
import { readNumber } from "./readRequirement.js";

/** Constraints on how many entries, elements or items a container holds. */
export interface CountContext {
  bounds: Bounds;
  forbidden: Set<number>;
}

export const makeCount = (): CountContext => ({
  bounds: makeBounds({ min: 0, max: Infinity }),
  forbidden: new Set()
});

type CountHandler = (
  ctx: CountContext,
  action: v.GenericPipeItem | v.GenericPipeItemAsync
) => void;

const withNumber =
  (apply: (ctx: CountContext, n: number) => void): CountHandler =>
  (ctx, action) => {
    const n = readNumber(action);
    if (n !== undefined) apply(ctx, n);
  };

/** Handlers for one family of counting actions, such as `size`, `min_size`, `max_size` and `not_size`. */
export const countHandlers = (
  family: string
): Record<string, CountHandler> => ({
  [family]: withNumber((ctx, n) => {
    tightenMin(ctx.bounds, n);
    tightenMax(ctx.bounds, n);
  }),
  [`min_${family}`]: withNumber((ctx, n) => tightenMin(ctx.bounds, n)),
  [`max_${family}`]: withNumber((ctx, n) => tightenMax(ctx.bounds, n)),
  [`not_${family}`]: withNumber((ctx, n) => ctx.forbidden.add(n))
});

/** The allowed count closest to `preferred`, or the lower bound when the bounds contradict each other. */
export const pickCount = (ctx: CountContext, preferred: number): number =>
  pickAvoiding(
    ctx.bounds,
    ctx.forbidden,
    Math.max(ctx.bounds.min, Math.min(preferred, ctx.bounds.max))
  );
