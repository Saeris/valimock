import { describe, expect, it } from "vite-plus/test";
import * as v from "valibot";
import { captureWarnings } from "./helpers/captureWarnings.js";

const day = new Date(`2025-01-01T00:00:00.000Z`);
const later = new Date(`2025-01-01T00:00:00.003Z`);
const at = (ms: number): Date => new Date(day.getTime() + ms);
const letters = v.picklist([`a`, `b`, `c`, `d`, `e`, `f`]);
const digit = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(9));

/** Each pipe rejects a mock that ignores its last actions often enough for 40 mocks to catch it. */
const cases: Record<string, (v.GenericSchema | v.GenericSchemaAsync)[]> = {
  array: [
    v.pipe(v.array(letters), v.notLength(1), v.notLength(3), v.maxLength(4)),
    v.pipe(v.array(letters), v.excludes(`a`), v.minLength(4)),
    v.pipe(v.array(letters), v.includes(`a`), v.excludes(`b`), v.length(5)),
    v.pipe(
      v.array(digit),
      v.everyItem((n) => n > 5)
    ),
    v.pipe(
      v.array(digit),
      v.someItem((n) => n === 7)
    ),
    v.pipe(
      v.array(digit),
      v.someItem((n) => n === 7),
      v.someItem((n) => n === 8),
      v.includes(3),
      v.length(3)
    ),
    // One item can pass several `someItem` predicates, and the pipe has no room for more.
    v.pipe(
      v.array(digit),
      v.includes(7),
      v.someItem((n) => n > 5),
      v.length(1)
    ),
    // The usual `checkItems` example: unique items, which depends on the neighbours.
    v.pipe(
      v.array(letters),
      v.checkItems((item, i, all) => all.indexOf(item) === i),
      v.includes(`a`),
      v.length(5)
    ),
    v.pipe(
      v.array(digit),
      v.filterItems((n) => n % 2 === 0),
      v.minLength(3)
    ),
    v.pipe(
      v.array(digit),
      v.sortItems((a, b) => b - a),
      v.includes(4),
      v.minLength(4)
    )
  ],
  tuple: [
    v.pipe(v.tuple([letters, letters]), v.length(2), v.nonEmpty()),
    v.pipe(v.tuple([letters, letters]), v.includes(`a`)),
    v.pipe(v.strictTuple([letters, letters]), v.excludes(`a`)),
    v.pipe(
      v.tuple([digit, digit]),
      v.everyItem((n) => n > 3)
    ),
    v.pipe(
      v.tuple([digit, digit]),
      v.someItem((n) => n > 5)
    ),
    v.pipe(
      v.tuple([digit, digit]),
      v.checkItems((item, i, all) => all.indexOf(item) === i)
    ),
    v.pipe(v.tupleWithRest([letters], digit), v.minLength(4)),
    v.pipe(v.looseTuple([letters]), v.minLength(2), v.notLength(2))
  ],
  map: [
    v.pipe(v.map(v.string(), digit), v.size(3)),
    v.pipe(v.map(v.picklist([1, 2, 3, 4, 5]), digit), v.minSize(4)),
    v.pipe(v.map(v.string(), digit), v.maxSize(0)),
    v.pipe(v.map(v.string(), digit), v.notSize(1)),
    v.pipeAsync(v.mapAsync(v.string(), digit), v.minSize(2))
  ],
  record: [
    v.pipe(v.record(v.string(), digit), v.entries(3)),
    v.pipe(v.record(letters, digit), v.minEntries(5)),
    v.pipe(v.record(v.string(), digit), v.maxEntries(0)),
    v.pipe(v.record(v.string(), digit), v.notEntries(1))
  ],
  object: [
    v.pipe(
      v.object({ a: digit, b: v.optional(digit), c: v.nullish(digit) }),
      v.entries(2)
    ),
    v.pipe(
      v.object({ a: v.optional(digit), b: v.optional(digit) }),
      v.maxEntries(1)
    ),
    v.pipe(
      v.object({ a: v.exactOptional(digit), b: v.exactOptional(digit) }),
      v.minEntries(1)
    ),
    v.pipe(v.object({ a: digit, b: v.optional(digit) }), v.notEntries(2)),
    // `parse` puts a key with a default back, so only `b` can go.
    v.pipe(
      v.object({ a: v.optional(digit, 1), b: v.optional(digit) }),
      v.entries(1)
    ),
    v.pipe(v.objectWithRest({ a: digit }, letters), v.minEntries(3)),
    v.pipe(v.looseObject({ a: digit }), v.minEntries(3)),
    v.pipeAsync(v.objectAsync({ a: v.optional(digit) }), v.maxEntries(0))
  ],
  number: [
    // An exclusive bound must exclude its own value at any magnitude, not only near zero.
    v.pipe(v.number(), v.integer(), v.gtValue(5), v.ltValue(7)),
    v.pipe(v.number(), v.integer(), v.gtValue(1e6), v.maxValue(1e6 + 1)),
    v.pipe(v.number(), v.integer(), v.gtValue(-8), v.ltValue(-6)),
    v.pipe(v.number(), v.toMinValue(10), v.toMaxValue(20))
  ],
  bigint: [
    v.pipe(v.bigint(), v.minValue(1n), v.maxValue(2n), v.notValue(1n)),
    v.pipe(v.bigint(), v.minValue(1n), v.maxValue(4n), v.notValues([2n, 3n])),
    v.pipe(v.bigint(), v.multipleOf(7n)),
    v.pipe(v.bigint(), v.multipleOf(5n), v.minValue(-9n), v.maxValue(-1n)),
    v.pipe(v.bigint(), v.maxValue(-5n)),
    v.pipe(v.bigint(), v.values([1n, 2n, 3n]), v.notValue(2n), v.gtValue(1n)),
    v.pipe(v.bigint(), v.toMinValue(10n), v.toMaxValue(20n))
  ],
  date: [
    v.pipe(v.date(), v.gtValue(day), v.ltValue(at(2))),
    v.pipe(v.date(), v.values([day, later]), v.notValue(day)),
    v.pipe(v.date(), v.minValue(day), v.maxValue(at(1)), v.notValue(day)),
    v.pipe(
      v.date(),
      v.minValue(day),
      v.maxValue(later),
      v.notValues([day, later])
    ),
    // The tightest bound applies, not the last one.
    v.pipe(v.date(), v.minValue(at(2)), v.minValue(day), v.maxValue(later)),
    v.pipe(v.date(), v.toMinValue(day), v.toMaxValue(later))
  ],
  choice: [
    v.pipe(v.boolean(), v.value(true)),
    v.pipe(v.boolean(), v.notValue(true)),
    v.pipe(
      v.boolean(),
      v.check((accepted) => accepted)
    ),
    v.pipe(v.boolean(), v.toBoolean()),
    v.pipe(letters, v.values([`a`, `b`]), v.notValue(`a`)),
    v.pipe(letters, v.notValues([`a`, `b`, `c`, `d`])),
    v.pipe(
      letters,
      v.guard((letter): letter is `b` => letter === `b`)
    ),
    v.pipe(v.enum({ low: 1, mid: 2, high: 3 }), v.gtValue(1), v.ltValue(3)),
    v.pipe(v.enum({ low: 1, mid: 2, high: 3 }), v.toNumber(), v.minValue(3))
  ]
};

describe.each(Object.entries(cases))(`%s actions`, (_name, schemas) => {
  it.each(schemas)(
    `the mock survives the whole pipe unchanged, without a warning (%#)`,
    async (schema) => {
      const { mock, warnings } = captureWarnings();
      for (let i = 0; i < 40; i++) {
        const result = mock(schema);
        // oxlint-disable-next-line no-await-in-loop -- each mock is checked before the next one is made
        const parsed = await v.safeParseAsync(schema, result);
        expect(parsed.issues).toBeUndefined();
        expect(parsed.output).toStrictEqual(result);
      }
      expect(warnings).toEqual([]);
    }
  );
});

describe(`pipes no mock can satisfy`, () => {
  // A wrong mock that arrives without a word is what sends people debugging their schema.
  it.each([
    [
      v.pipe(
        v.array(digit),
        v.everyItem(() => false)
      ),
      `every_item`
    ],
    [v.pipe(v.tuple([digit]), v.length(2)), `length`],
    [v.pipe(v.map(v.string(), digit), v.minSize(3), v.maxSize(1)), `max_size`],
    [
      v.pipe(v.record(v.picklist([`a`]), digit), v.minEntries(2)),
      `min_entries`
    ],
    [v.pipe(v.object({ a: digit }), v.entries(0)), `entries`],
    [v.pipe(v.object({ a: digit }), v.minEntries(2)), `min_entries`],
    [v.pipe(v.bigint(), v.value(3n), v.notValue(3n)), `not_value`],
    [v.pipe(v.date(), v.value(day), v.gtValue(day)), `gt_value`],
    [v.pipe(v.boolean(), v.values([true]), v.notValue(true)), `not_value`]
  ])(`warn once and name the failed action (%#)`, (schema, type) => {
    const { mock, warnings } = captureWarnings();
    expect(v.safeParse(schema, mock(schema)).success).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(new RegExp(`fails: ${type}$`));
  });

  it(`async predicates are reported as unhandled, since mocking is synchronous`, () => {
    const { mock, warnings } = captureWarnings();
    mock(
      v.pipeAsync(
        v.array(digit),
        v.checkItemsAsync(async () => true)
      )
    );
    mock(
      v.pipeAsync(
        v.boolean(),
        v.checkAsync(async () => true)
      )
    );
    expect(warnings).toEqual([
      `Unhandled array validation: check_items`,
      `Unhandled boolean validation: check`
    ]);
  });
});
