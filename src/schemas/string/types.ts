import type { Faker } from "@faker-js/faker";
import type * as v from "valibot";
import type { SchemaMaybeWithPipe } from "../../types.js";

/** A unit Valibot measures string size in: UTF-16 code units (`length`), UTF-8 bytes, Unicode code points or grapheme clusters. */
export type StringUnit = `length` | `bytes` | `code_points` | `graphemes`;

/** An exact size constraint in one unit. */
export interface UnitBounds {
  min: number;
  max: number;
  forbidden: Set<number>;
}

/**
 * Constraint state accumulated while walking a string schema's pipe.
 * Phases read from and write to a single Context as the pipeline executes.
 */
export interface StringContext {
  readonly schema: SchemaMaybeWithPipe<
    v.StringSchema<v.ErrorMessage<v.StringIssue> | undefined>
  >;
  readonly keyName: string | undefined;
  readonly faker: Faker;

  /** Resolved length bounds. `min` is inclusive lower bound, `max` is inclusive upper bound. Every size unit narrows them as if it counted `.length`, which is exact for ASCII, so generators size their output to these; `units` holds the exact constraints. */
  bounds: { min: number; max: number };
  /** Exact size constraints per unit, counted the way Valibot counts them. `satisfies` checks these. */
  units: Record<StringUnit, UnitBounds>;
  /** Set when an `empty` action is present — generation short-circuits to "". */
  forceEmpty: boolean;
  /** A named string format (e.g. `email`, `uuid`) when a format-validation action is detected. */
  format: string | undefined;
  /** The action that set `format`, used to check that a transformed format value is still valid. */
  formatAction: v.GenericPipeItem | v.GenericPipeItemAsync | undefined;
  /** Regex requirement collected from one or more `regex` actions. */
  regex: RegExp | undefined;
  /** Example values from `examples` metadata actions. Used as cheap, valid generators when present. */
  examples: readonly string[] | undefined;
  /** Substring requirements collected from `includes`/`startsWith`/`endsWith` actions. */
  includes: readonly string[];
  startsWith: string | undefined;
  endsWith: string | undefined;
  /** Excluded substrings (from `excludes` actions). */
  excludes: readonly string[];

  /** Forbidden exact sizes from the `not_*` size actions, all read as lengths like `bounds`. */
  forbiddenLengths: Set<number>;
  /** Exact value pin from `value` action. Wins over generators. */
  exactValue: string | undefined;
  /** Allow-list from `values` action. */
  allowedValues: readonly string[] | undefined;
  /** Forbidden exact values from `not_value` / `not_values` actions. */
  forbiddenValues: Set<string>;

  /** Word-count bounds (from words / min_words / max_words actions). */
  wordBounds: { min: number; max: number };
  /** Forbidden exact word counts (from not_words). */
  forbiddenWordCounts: Set<number>;
  /** Set when any word-count action was collected (so the generator routes to word output). */
  wordCountSet: boolean;
  /** Locales the word actions segment with, as Valibot does. */
  wordLocales: Intl.LocalesArgument;
  /** Set by `non_trimmed`: the value needs leading or trailing whitespace. */
  requireEdgeWhitespace: boolean;
  /** String-to-string transformations (and `trimmed`, as a trim) in pipe order. The mock must be a value each one leaves unchanged. */
  transforms: Array<(value: string) => string>;
  /** Lexicographic lower and upper bounds from string `minValue` / `gtValue` / `maxValue` / `ltValue`. */
  lowerValue: { value: string; inclusive: boolean } | undefined;
  upperValue: { value: string; inclusive: boolean } | undefined;

  /**
   * Scratch space for user-supplied action handlers (`stringActions`) to hand
   * data to their format generators (`stringFormats`), such as the accepted
   * MIME types collected from an action's `requirement`. Valimock never reads
   * or writes it.
   */
  readonly custom: Record<string, unknown>;

  /** Diagnostics — unknown action types, conflicting constraints, etc. Surfaced via `Valimock.options`. */
  warnings: string[];
}

/**
 * Handler invoked by the `collectConstraints` phase for a single pipe item.
 * Pure: mutates only the provided Context.
 */
export type ActionHandler = (
  ctx: StringContext,
  action: v.GenericPipeItem | v.GenericPipeItemAsync
) => void;

/**
 * Produces a candidate string for the format recorded in `ctx.format`.
 * Generators should honor `ctx.bounds` where the format allows variable
 * length, and otherwise return a format-valid value and let the retry loop
 * surface the conflict.
 */
export type FormatGenerator = (ctx: StringContext) => string;

/**
 * A phase is a single ordered pass over the Context. Returns the (possibly produced) value
 * once `generate` phase has run; earlier phases return undefined.
 */
export type Phase = (ctx: StringContext) => string | undefined;

/** Default max length when no upper bound is specified by the schema. */
export const DEFAULT_MAX_LENGTH = 128;

/** Cap on enforceConstraints regeneration attempts; prevents the recursion bug we replaced. */
export const ENFORCE_RETRY_BUDGET = 16;
