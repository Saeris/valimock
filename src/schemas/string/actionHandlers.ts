import type * as v from "valibot";
import {
  readArray,
  readNumber,
  readRequirement,
  readString
} from "../../utils/readRequirement.js";
import { runAction } from "../../utils/runAction.js";
import type { ActionHandler, StringContext, StringUnit } from "./types.js";

const setFormat =
  (name: string): ActionHandler =>
  (ctx, action): void => {
    ctx.format = name;
    ctx.formatAction = action;
  };

// Each size handler records the exact constraint in `ctx.units[unit]` and narrows `ctx.bounds`, the ASCII reading of every unit that generators size their output to.
const setExact =
  (unit: StringUnit): ActionHandler =>
  (ctx, action): void => {
    const len = readNumber(action);
    if (len === undefined) return;
    ctx.bounds = { min: len, max: len };
    const exact = ctx.units[unit];
    exact.min = Math.max(exact.min, len);
    exact.max = Math.min(exact.max, len);
  };

const setMin =
  (unit: StringUnit): ActionHandler =>
  (ctx, action): void => {
    const min = readNumber(action);
    if (min === undefined) return;
    ctx.bounds = { min: Math.max(ctx.bounds.min, min), max: ctx.bounds.max };
    if (ctx.bounds.max < ctx.bounds.min) ctx.bounds.max = ctx.bounds.min;
    ctx.units[unit].min = Math.max(ctx.units[unit].min, min);
  };

const setMax =
  (unit: StringUnit): ActionHandler =>
  (ctx, action): void => {
    const max = readNumber(action);
    if (max === undefined) return;
    ctx.bounds = { min: ctx.bounds.min, max: Math.min(ctx.bounds.max, max) };
    if (ctx.bounds.min > ctx.bounds.max) ctx.bounds.min = ctx.bounds.max;
    ctx.units[unit].max = Math.min(ctx.units[unit].max, max);
  };

const addForbidden =
  (unit: StringUnit): ActionHandler =>
  (ctx, action): void => {
    const len = readNumber(action);
    if (len === undefined) return;
    ctx.forbiddenLengths.add(len);
    ctx.units[unit].forbidden.add(len);
  };

/** Words actions carry the locales Valibot segments words with; count with the same ones. */
const setWordLocales = (
  ctx: StringContext,
  action: v.GenericPipeItem | v.GenericPipeItemAsync
): void => {
  if (`locales` in action) {
    // Valibot types the words actions' `locales` as `Intl.LocalesArgument`.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
    ctx.wordLocales = action.locales as Intl.LocalesArgument;
  }
};

/** A string-to-string transformation, applied with Valibot's own `~run`. */
const addTransform: ActionHandler = (ctx, action) => {
  ctx.transforms.push((value) => {
    const output = runAction(action, value)?.value;
    return typeof output === `string` ? output : value;
  });
};

/** Lexicographic bounds from `minValue` / `gtValue` (lower) and `maxValue` / `ltValue` (upper) with a string requirement; the tightest of each side wins. */
const setValueBound =
  (side: `lower` | `upper`, inclusive: boolean): ActionHandler =>
  (ctx, action): void => {
    const value = readString(action);
    if (value === undefined) return;
    const current = side === `lower` ? ctx.lowerValue : ctx.upperValue;
    const tighter =
      current === undefined ||
      (side === `lower` ? value > current.value : value < current.value) ||
      (value === current.value && !inclusive);
    if (!tighter) return;
    if (side === `lower`) ctx.lowerValue = { value, inclusive };
    else ctx.upperValue = { value, inclusive };
  };

/**
 * Registry of action handlers keyed by Valibot action `type`.
 *
 * Adding support for a new Valibot string action means adding one entry here.
 * Handlers mutate the Context to record the constraint they encode. Format-
 * selecting actions (e.g. `email`) record themselves as `ctx.format` so the
 * `selectGenerator` phase can route generation through the right faker call.
 *
 * Actions not present in this registry are not silently skipped — the
 * `collectConstraints` phase appends a warning to `ctx.warnings`.
 */
export const actionHandlers: Record<string, ActionHandler> = {
  // ── Length / size constraints ─────────────────────────────────────────
  length: setExact(`length`),
  min_length: setMin(`length`),
  max_length: setMax(`length`),
  not_length: addForbidden(`length`),
  bytes: setExact(`bytes`),
  min_bytes: setMin(`bytes`),
  max_bytes: setMax(`bytes`),
  not_bytes: addForbidden(`bytes`),
  code_points: setExact(`code_points`),
  min_code_points: setMin(`code_points`),
  max_code_points: setMax(`code_points`),
  not_code_points: addForbidden(`code_points`),
  graphemes: setExact(`graphemes`),
  min_graphemes: setMin(`graphemes`),
  max_graphemes: setMax(`graphemes`),
  not_graphemes: addForbidden(`graphemes`),
  words: (ctx, action) => {
    const n = readNumber(action);
    if (n === undefined) return;
    ctx.wordBounds = { min: n, max: n };
    ctx.wordCountSet = true;
    setWordLocales(ctx, action);
  },
  min_words: (ctx, action) => {
    const n = readNumber(action);
    if (n === undefined) return;
    ctx.wordBounds = {
      min: Math.max(ctx.wordBounds.min, n),
      max: Math.max(ctx.wordBounds.max, n)
    };
    ctx.wordCountSet = true;
    setWordLocales(ctx, action);
  },
  max_words: (ctx, action) => {
    const n = readNumber(action);
    if (n === undefined) return;
    ctx.wordBounds = {
      min: Math.min(ctx.wordBounds.min, n),
      max: Math.min(ctx.wordBounds.max, n)
    };
    ctx.wordCountSet = true;
    setWordLocales(ctx, action);
  },
  not_words: (ctx, action) => {
    const n = readNumber(action);
    if (n === undefined) return;
    ctx.forbiddenWordCounts.add(n);
    ctx.wordCountSet = true;
    setWordLocales(ctx, action);
  },
  non_empty: (ctx) => {
    if (ctx.bounds.min < 1) ctx.bounds.min = 1;
    if (ctx.units.length.min < 1) ctx.units.length.min = 1;
  },
  empty: (ctx) => {
    ctx.forceEmpty = true;
  },
  // A string is trimmed exactly when trimming leaves it unchanged, so `trimmed` is the fixed-point check of a trim.
  trimmed: (ctx) => {
    ctx.transforms.push((value) => value.trim());
  },
  non_trimmed: (ctx) => {
    ctx.requireEdgeWhitespace = true;
  },

  // ── Lexicographic constraints (string requirements) ───────────────────
  min_value: setValueBound(`lower`, true),
  gt_value: setValueBound(`lower`, false),
  max_value: setValueBound(`upper`, true),
  lt_value: setValueBound(`upper`, false),

  // ── String-to-string transformations ──────────────────────────────────
  // Valimock returns the pipe's output, and `parse` must hand it back unchanged, so the mock has to be a value each of these leaves as it is.
  to_string: addTransform,
  trim: addTransform,
  trim_start: addTransform,
  trim_end: addTransform,
  to_lower_case: addTransform,
  to_upper_case: addTransform,
  normalize: addTransform,
  to_camel_case: addTransform,
  to_kebab_case: addTransform,
  to_pascal_case: addTransform,
  to_snake_case: addTransform,
  to_min_value: addTransform,
  to_max_value: addTransform,

  // ── Exact-value constraints ───────────────────────────────────────────
  value: (ctx, action) => {
    const req = readString(action);
    if (req !== undefined) ctx.exactValue = req;
  },
  values: (ctx, action) => {
    const allowed = readArray(
      action,
      (x): x is string => typeof x === `string`
    );
    if (allowed) ctx.allowedValues = allowed;
  },
  not_value: (ctx, action) => {
    const req = readString(action);
    if (req !== undefined) ctx.forbiddenValues.add(req);
  },
  not_values: (ctx, action) => {
    const allowed = readArray(
      action,
      (x): x is string => typeof x === `string`
    );
    if (allowed) for (const v of allowed) ctx.forbiddenValues.add(v);
  },

  // ── Pattern constraints ───────────────────────────────────────────────
  regex: (ctx, action) => {
    const req = readRequirement(action);
    if (req instanceof RegExp) ctx.regex = req;
  },
  includes: (ctx, action) => {
    const req = readString(action);
    if (req !== undefined) ctx.includes = [...ctx.includes, req];
  },
  starts_with: (ctx, action) => {
    const req = readString(action);
    if (req !== undefined) ctx.startsWith = req;
  },
  ends_with: (ctx, action) => {
    const req = readString(action);
    if (req !== undefined) ctx.endsWith = req;
  },
  excludes: (ctx, action) => {
    const req = readString(action);
    if (req !== undefined) ctx.excludes = [...ctx.excludes, req];
  },

  // ── Metadata ──────────────────────────────────────────────────────────
  // Valibot keeps examples on `examples`, not `requirement`.
  examples: (ctx, action) => {
    const examples =
      `examples` in action && Array.isArray(action.examples)
        ? action.examples.filter((x): x is string => typeof x === `string`)
        : [];
    if (examples.length > 0) ctx.examples = examples;
  },

  // ── Format selectors ──────────────────────────────────────────────────
  // These don't constrain length; they pick the named format used by
  // `selectGenerator` to find a matching faker call.
  base64: setFormat(`base64`),
  bic: setFormat(`bic`),
  credit_card: setFormat(`credit_card`),
  cuid2: setFormat(`cuid2`),
  decimal: setFormat(`decimal`),
  digits: setFormat(`digits`),
  domain: setFormat(`domain`),
  email: setFormat(`email`),
  emoji: setFormat(`emoji`),
  hex_color: setFormat(`hex_color`),
  hexadecimal: setFormat(`hexadecimal`),
  imei: setFormat(`imei`),
  ip: setFormat(`ip`),
  ipv4: setFormat(`ipv4`),
  ipv6: setFormat(`ipv6`),
  hash: setFormat(`hash`),
  isbn: setFormat(`isbn`),
  mac48: setFormat(`mac48`),
  mac64: setFormat(`mac64`),
  rfc_email: setFormat(`rfc_email`),
  slug: setFormat(`slug`),
  iso_date: setFormat(`iso_date`),
  iso_date_time: setFormat(`iso_date_time`),
  iso_date_time_second: setFormat(`iso_date_time_second`),
  iso_time: setFormat(`iso_time`),
  iso_time_second: setFormat(`iso_time_second`),
  iso_timestamp: setFormat(`iso_timestamp`),
  iso_week: setFormat(`iso_week`),
  isrc: setFormat(`isrc`),
  jws_compact: setFormat(`jws_compact`),
  ksuid: setFormat(`ksuid`),
  mac: setFormat(`mac`),
  nanoid: setFormat(`nanoid`),
  octal: setFormat(`octal`),
  ulid: setFormat(`ulid`),
  url: setFormat(`url`),
  uuid: setFormat(`uuid`)
};

/** Returns the set of action types currently handled by the registry. */
export const knownActionTypes = new Set<string>(Object.keys(actionHandlers));
