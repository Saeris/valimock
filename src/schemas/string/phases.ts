import RandExp from "randexp";
import { walkPipe } from "../../utils/walkPipe.js";
import { unhandledValidation } from "../../utils/warnings.js";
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
  type StringContext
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
  walkPipe(ctx.schema, ctx, handlers, (type) => {
    ctx.warnings.push(unhandledValidation(`string`, type));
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
    const hi = Math.max(lo, ctx.wordBounds.max);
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
  if (ctx.format !== undefined) return value;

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

  // `trimmed` strips any edge whitespace a generator produced. `non_trimmed` gets a leading space, which padding and truncation keep because both work on the tail. A `startsWith` prefix wins; `satisfies` then decides.
  if (ctx.edgeWhitespace === `forbidden`) {
    out = out.trim();
  } else if (
    ctx.edgeWhitespace === `required` &&
    ctx.startsWith === undefined &&
    out === out.trim()
  ) {
    out = ` ${out}`;
  }

  if (out.length < ctx.bounds.min) {
    out += ctx.faker.string.alpha(ctx.bounds.min - out.length);
  }
  if (out.length > ctx.bounds.max) {
    // Truncate while preserving startsWith / endsWith requirements where possible.
    if (ctx.endsWith !== undefined && out.endsWith(ctx.endsWith)) {
      const keepTail = ctx.endsWith;
      const room = Math.max(0, ctx.bounds.max - keepTail.length);
      out = out.slice(0, room) + keepTail;
    } else {
      out = out.slice(0, ctx.bounds.max);
    }
  }

  return out;
};

/**
 * Approximate Valibot's `Intl.Segmenter({granularity: "word"})` count using
 * Intl.Segmenter when available, falling back to a `/\S+/g` match. For our
 * lorem output the two agree.
 */
const countWords = (value: string): number => {
  if (typeof Intl !== `undefined` && `Segmenter` in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: `word` });
    let count = 0;
    for (const seg of segmenter.segment(value)) if (seg.isWordLike) count++;
    return count;
  }
  return value.match(/\S+/g)?.length ?? 0;
};

/** True iff `value` satisfies every constraint encoded in `ctx`. */
export const satisfies = (value: string, ctx: StringContext): boolean => {
  if (value.length < ctx.bounds.min || value.length > ctx.bounds.max) {
    return false;
  }
  if (ctx.forbiddenLengths.has(value.length)) return false;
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
  if (ctx.edgeWhitespace !== undefined) {
    const hasEdgeWhitespace = value !== value.trim();
    if (hasEdgeWhitespace !== (ctx.edgeWhitespace === `required`)) return false;
  }
  if (ctx.wordCountSet) {
    const count = countWords(value);
    if (count < ctx.wordBounds.min || count > ctx.wordBounds.max) return false;
    if (ctx.forbiddenWordCounts.has(count)) return false;
  }
  return true;
};

export { ENFORCE_RETRY_BUDGET };
