import RandExp from "randexp";
import { runAction } from "../../utils/runAction.js";
import { walkPipe } from "../../utils/walkPipe.js";
import { unhandledAction } from "../../utils/warnings.js";
import { actionHandlers } from "./actionHandlers.js";
import { formatGenerators } from "./formatGenerators.js";
import {
  keyNameGeneratorsByLowercase,
  findFakerForKeyName,
  type MockeryMapper
} from "./keyNameGenerators.js";
import {
  type ActionHandler,
  DEFAULT_MAX_LENGTH,
  ENFORCE_RETRY_BUDGET,
  type FormatGenerator,
  type StringContext,
  type StringUnit
} from "./types.js";

/** Extra context the `generate` phase needs but Context shouldn't expose to handlers. */
export interface GenerateExtras {
  /** Format generators to consult instead of the built-in registry. */
  formatGenerators?: Record<string, FormatGenerator>;
  mockeryMapper?: MockeryMapper;
  onDeprecatedMapper?: () => void;
}

/**
 * Phase 1 — walk the schema's pipe and accumulate constraint state.
 * Each action's handler reads the action's `requirement` field and mutates
 * the Context. Unknown action types are recorded as warnings.
 *
 * `handlers` defaults to the built-in registry; `Valimock` passes a table
 * with the user's `stringActions` merged over it.
 */
export const collectConstraints = (
  ctx: StringContext,
  handlers: Record<string, ActionHandler> = actionHandlers
): undefined => {
  walkPipe(ctx.schema, ctx, handlers, (type, kind) => {
    ctx.warnings.push(unhandledAction(`string`, type, kind));
  });
  return undefined;
};

/**
 * Phase 2 — produce a candidate string. Selection order:
 *   1. `forceEmpty` → ""
 *   2. Examples metadata → pick one at random
 *   3. Format (email/uuid/ip/...) → format generator
 *   4. Regex → RandExp with bounded length
 *   5. Custom `stringMap` keyed by keyName (handled by Valimock.options.stringMap; see generateString)
 *   6. Named generator by keyName (e.g. `firstName`, `username`)
 *   7. Faker key-name autodiscovery (consulting the deprecated mockeryMapper first if present)
 *   8. Default lorem word
 */
export const generate = (
  ctx: StringContext,
  extras: GenerateExtras = {}
): string => {
  if (ctx.forceEmpty) return ``;

  if (ctx.examples && ctx.examples.length > 0) {
    return ctx.faker.helpers.arrayElement(ctx.examples);
  }

  // Word-count constraints route through faker.lorem.words rather than the
  // format generator, since format outputs (emails, uuids) aren't multi-word.
  if (ctx.wordCountSet) {
    const lo = Math.max(1, ctx.wordBounds.min);
    // Without a max (minWords / notWords alone) the bound is MAX_SAFE_INTEGER, which faker cannot build an array of; ten words past the minimum is plenty.
    const hi = Math.max(lo, Math.min(ctx.wordBounds.max, lo + 10));
    let count = ctx.faker.number.int({ min: lo, max: hi });
    // Avoid forbidden counts by nudging within bounds.
    while (ctx.forbiddenWordCounts.has(count) && count + 1 <= hi) count += 1;
    while (ctx.forbiddenWordCounts.has(count) && count - 1 >= lo) count -= 1;
    return ctx.faker.lorem.words(count);
  }

  const generators = extras.formatGenerators ?? formatGenerators;
  if (ctx.format && ctx.format in generators) {
    return generators[ctx.format](ctx);
  }

  if (ctx.regex) {
    const generator = new RandExp(ctx.regex);
    generator.randInt = (min: number, max: number): number =>
      ctx.faker.number.int({ min, max });
    if (ctx.bounds.max < DEFAULT_MAX_LENGTH) generator.max = ctx.bounds.max;
    return generator.gen();
  }

  if (ctx.keyName !== undefined) {
    const named = keyNameGeneratorsByLowercase.get(ctx.keyName.toLowerCase());
    if (named) return named(ctx);
    const autoDiscovered = findFakerForKeyName(
      ctx.keyName,
      ctx.faker,
      extras.mockeryMapper,
      extras.onDeprecatedMapper
    );
    if (autoDiscovered) return String(autoDiscovered());
  }

  return ctx.faker.lorem.word();
};

const UNITS: readonly StringUnit[] = [
  `length`,
  `bytes`,
  `code_points`,
  `graphemes`
];

let byteEncoder: TextEncoder | undefined;
let graphemeSegmenter: Intl.Segmenter | undefined;

/** The value's grapheme clusters, segmented as Valibot's `_getGraphemeCount` does. */
const graphemesOf = (value: string): string[] => {
  graphemeSegmenter ??= new Intl.Segmenter();
  return Array.from(
    graphemeSegmenter.segment(value),
    (segment) => segment.segment
  );
};

/** Size of `value` in `unit`, matching Valibot's `_getByteCount`, `_getCodePointCount` and `_getGraphemeCount`. */
const countUnit = (value: string, unit: StringUnit): number => {
  if (unit === `bytes`) {
    byteEncoder ??= new TextEncoder();
    return byteEncoder.encode(value).length;
  }
  if (unit === `code_points`) {
    // A surrogate pair is one code point; a lone surrogate counts as one.
    let count = value.length;
    for (let i = 0; i < value.length - 1; i++) {
      if ((value.codePointAt(i) ?? 0) > 0xff_ff) {
        i++;
        count--;
      }
    }
    return count;
  }
  if (unit === `graphemes`) return graphemesOf(value).length;
  return value.length;
};

/** True when every unit counts the same as `.length`: ASCII, with no CR LF pair (one grapheme). */
const isUniform = (value: string): boolean => {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 0x7f) return false;
  }
  return !value.includes(`\r\n`);
};

/** Checks `value` against the exact unit constraints: upper bounds only, or all of them. */
const fitsUnits = (
  value: string,
  ctx: StringContext,
  checkMin: boolean
): boolean => {
  let uniform: boolean | undefined;
  for (const unit of UNITS) {
    const { min, max, forbidden } = ctx.units[unit];
    if (
      max === Infinity &&
      (!checkMin || (min === 0 && forbidden.size === 0))
    ) {
      continue;
    }
    uniform ??= isUniform(value);
    const size = uniform ? value.length : countUnit(value, unit);
    if (size > max) return false;
    if (checkMin && (size < min || forbidden.has(size))) return false;
  }
  return true;
};

/** How many ASCII characters `value` needs to reach every lower bound (each adds one to every unit). */
const sizeDeficit = (value: string, ctx: StringContext): number => {
  if (isUniform(value)) return ctx.bounds.min - value.length;
  let deficit = 0;
  for (const unit of UNITS) {
    const { min } = ctx.units[unit];
    if (min > 0) deficit = Math.max(deficit, min - countUnit(value, unit));
  }
  return deficit;
};

/**
 * Cut `value` down to the upper bounds, keeping an `endsWith` tail. ASCII is sliced against `bounds` as before; anything else drops whole grapheme clusters until every exact unit bound holds, so an emoji or accented letter is never split.
 */
const truncate = (value: string, ctx: StringContext): string => {
  const keepTail =
    ctx.endsWith !== undefined && value.endsWith(ctx.endsWith)
      ? ctx.endsWith
      : ``;
  if (isUniform(value)) {
    if (value.length <= ctx.bounds.max) return value;
    return (
      value.slice(0, Math.max(0, ctx.bounds.max - keepTail.length)) + keepTail
    );
  }
  const head = graphemesOf(value.slice(0, value.length - keepTail.length));
  let out = value;
  while (head.length > 0 && !fitsUnits(out, ctx, false)) {
    head.pop();
    out = head.join(``) + keepTail;
  }
  return out;
};

/**
 * Give a value edge whitespace for `nonTrimmed`: a space at the start unless a `startsWith` prefix owns it, else at the end unless an `endsWith` suffix does. It is added when the bounds leave room, and replaces the edge grapheme when they do not. With both edges owned the value is left alone for `satisfies` to judge.
 */
const addEdgeWhitespace = (value: string, ctx: StringContext): string => {
  const atStart = ctx.startsWith === undefined;
  if (!atStart && ctx.endsWith !== undefined) return value;
  const grown = atStart ? ` ${value}` : `${value} `;
  const fits = isUniform(grown)
    ? grown.length <= ctx.bounds.max
    : fitsUnits(grown, ctx, false);
  if (fits || value === ``) return grown;
  const graphemes = graphemesOf(value);
  return atStart
    ? ` ${graphemes.slice(1).join(``)}`
    : `${graphemes.slice(0, -1).join(``)} `;
};

const applyTransforms = (value: string, ctx: StringContext): string => {
  let out = value;
  for (const transform of ctx.transforms) out = transform(out);
  return out;
};

const isAboveLower = (
  value: string,
  lower: { value: string; inclusive: boolean }
): boolean => (lower.inclusive ? value >= lower.value : value > lower.value);

const isBelowUpper = (
  value: string,
  upper: { value: string; inclusive: boolean }
): boolean => (upper.inclusive ? value <= upper.value : value < upper.value);

/**
 * Phase 3 — make the candidate satisfy the resolved bounds.
 * Below min: pad with alpha. Above max: truncate, preserving startsWith /
 * endsWith requirements where possible. Required substrings get prepended /
 * appended / injected before length normalization. Re-run after a fresh
 * `generate()` when the first candidate is unsalvageable.
 *
 * When `ctx.format` is set we *skip* truncation and substring injection:
 * mutating a format-generated value (e.g. an email or UUID) almost always
 * breaks the regex. The retry loop will regenerate instead, and if no
 * generation satisfies the constraint set, the orchestrator surfaces a
 * warning rather than emitting an invalid value.
 */
export const enforce = (value: string, ctx: StringContext): string => {
  if (ctx.format !== undefined) {
    // A transformed format value is kept only if the format action still accepts it (an email lowercases cleanly; a BIC does not).
    if (ctx.transforms.length === 0 || ctx.formatAction === undefined) {
      return value;
    }
    const transformed = applyTransforms(value, ctx);
    return runAction(ctx.formatAction, transformed)?.ok ? transformed : value;
  }

  let out = value;

  if (ctx.startsWith !== undefined && !out.startsWith(ctx.startsWith)) {
    out = ctx.startsWith + out;
  }
  if (ctx.endsWith !== undefined && !out.endsWith(ctx.endsWith)) {
    out += ctx.endsWith;
  }
  for (const required of ctx.includes) {
    if (!out.includes(required)) out += required;
  }

  // Prefixing the lower bound keeps the value at or above it, and dropping the upper bound's last code unit by one keeps it below that bound whatever padding follows.
  const { lowerValue: lower, upperValue: upper } = ctx;
  if (lower !== undefined && !isAboveLower(out, lower)) {
    out = lower.value + (out === `` ? ctx.faker.string.alpha(1) : out);
  }
  if (upper !== undefined && !isBelowUpper(out, upper)) {
    const last = upper.value.charCodeAt(upper.value.length - 1);
    out =
      upper.value.slice(0, -1) +
      (last > 0 ? String.fromCharCode(last - 1) : ``);
  }

  const deficit = sizeDeficit(out, ctx);
  if (deficit > 0) out += ctx.faker.string.alpha(deficit);
  out = truncate(out, ctx);

  // Transforms can shorten the value (a trim, a case change that drops separators), so pad once more and re-apply them.
  if (ctx.transforms.length > 0) {
    out = applyTransforms(out, ctx);
    const shortBy = sizeDeficit(out, ctx);
    if (shortBy > 0) {
      out = applyTransforms(out + ctx.faker.string.alpha(shortBy), ctx);
    }
  }

  if (ctx.requireEdgeWhitespace && out === out.trim()) {
    out = addEdgeWhitespace(out, ctx);
  }

  return out;
};

/**
 * Count words the way Valibot's `_getWordCount` does, with the word actions' locales, falling back to a `/\S+/g` match without Intl.Segmenter.
 */
const countWords = (value: string, locales: Intl.LocalesArgument): number => {
  if (typeof Intl !== `undefined` && `Segmenter` in Intl) {
    const segmenter = new Intl.Segmenter(locales, { granularity: `word` });
    let count = 0;
    for (const seg of segmenter.segment(value)) if (seg.isWordLike) count++;
    return count;
  }
  return value.match(/\S+/g)?.length ?? 0;
};

/** True iff `value` satisfies every constraint encoded in `ctx`. */
export const satisfies = (value: string, ctx: StringContext): boolean => {
  if (!fitsUnits(value, ctx, true)) return false;
  if (ctx.forbiddenValues.has(value)) return false;
  if (ctx.regex && !ctx.regex.test(value)) return false;
  if (ctx.startsWith !== undefined && !value.startsWith(ctx.startsWith)) {
    return false;
  }
  if (ctx.endsWith !== undefined && !value.endsWith(ctx.endsWith)) return false;
  for (const required of ctx.includes) {
    if (!value.includes(required)) return false;
  }
  for (const banned of ctx.excludes) if (value.includes(banned)) return false;
  if (ctx.requireEdgeWhitespace && value === value.trim()) return false;
  for (const transform of ctx.transforms) {
    if (transform(value) !== value) return false;
  }
  if (ctx.lowerValue !== undefined && !isAboveLower(value, ctx.lowerValue)) {
    return false;
  }
  if (ctx.upperValue !== undefined && !isBelowUpper(value, ctx.upperValue)) {
    return false;
  }
  if (ctx.wordCountSet) {
    const count = countWords(value, ctx.wordLocales);
    if (count < ctx.wordBounds.min || count > ctx.wordBounds.max) return false;
    if (ctx.forbiddenWordCounts.has(count)) return false;
  }
  return true;
};

export { ENFORCE_RETRY_BUDGET };
