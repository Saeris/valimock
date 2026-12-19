import * as fc from "fast-check";
import { describe, expect, it, vi } from "vite-plus/test";
import * as v from "valibot";
import { Valimock } from "../Valimock.js";
import { captureWarnings } from "./helpers/captureWarnings.js";

type StringPipeItem = v.PipeItem<string, string, v.BaseIssue<unknown>>;

const mock = new Valimock({ onWarn: () => {} }).mock;
const mockSchema = new Valimock().mock;

/** Mock `schema` 30 times; every value must parse back to itself and no warning may fire. */
const expectValidWithoutWarnings = (schema: v.GenericSchema<string>): void => {
  const { mock: warnMock, warnings } = captureWarnings();
  for (let i = 0; i < 30; i++) {
    const result = warnMock(schema);
    expect(v.parse(schema, result)).toBe(result);
  }
  expect(warnings).toStrictEqual([]);
};

/** Mock a contradictory `schema` once and expect the "Could not satisfy" warning rather than silence. */
const expectUnsatisfiableWarning = (schema: v.GenericSchema<string>): void => {
  const { mock: warnMock, warnings } = captureWarnings();
  warnMock(schema);
  expect(warnings.some((w) => w.includes(`Could not satisfy`))).toBe(true);
};

/**
 * Format actions sortable by their *realistic* faker output length range — not
 * the theoretical regex minima. e.g. Valibot's email regex permits `a@b.co`
 * (6 chars) but `faker.internet.email()` reliably produces 15+ chars. We
 * filter on what we can actually generate so the property holds in practice.
 */
const formats = {
  base64: { minLen: 64, maxLen: 64, build: () => v.base64() },
  bic: { minLen: 8, maxLen: 11, build: () => v.bic() },
  // Once separators are stripped, faker outputs 13-16 digits (Visa min, Mastercard/Discover max).
  credit_card: { minLen: 13, maxLen: 16, build: () => v.creditCard() },
  cuid2: { minLen: 24, maxLen: 256, build: () => v.cuid2() },
  decimal: { minLen: 3, maxLen: 32, build: () => v.decimal() },
  digits: { minLen: 1, maxLen: 64, build: () => v.digits() },
  email: { minLen: 15, maxLen: 64, build: () => v.email() },
  // faker.internet.emoji() always returns exactly one grapheme. Most modern
  // emojis are 2 UTF-16 code units (surrogate pair) — though Valibot's regex
  // also accepts 1-code-unit chars like `©`, faker doesn't reliably hit them.
  emoji: { minLen: 2, maxLen: 2, build: () => v.emoji() },
  hex_color: { minLen: 7, maxLen: 7, build: () => v.hexColor() },
  hexadecimal: { minLen: 1, maxLen: 64, build: () => v.hexadecimal() },
  // IMEI has exactly two valid lengths: 15 (digits-only) or 18 (dashed groups).
  // Lengths 16-17 are unsatisfiable. Use a generous max here; satisfiability filter handles it.
  imei: { minLen: 15, maxLen: 18, build: () => v.imei() },
  ip: { minLen: 7, maxLen: 39, build: () => v.ip() },
  ipv4: { minLen: 7, maxLen: 15, build: () => v.ipv4() },
  ipv6: { minLen: 15, maxLen: 39, build: () => v.ipv6() },
  iso_date: { minLen: 10, maxLen: 10, build: () => v.isoDate() },
  iso_date_time: { minLen: 16, maxLen: 16, build: () => v.isoDateTime() },
  iso_time: { minLen: 5, maxLen: 5, build: () => v.isoTime() },
  iso_time_second: { minLen: 8, maxLen: 8, build: () => v.isoTimeSecond() },
  iso_timestamp: { minLen: 24, maxLen: 24, build: () => v.isoTimestamp() },
  iso_week: { minLen: 8, maxLen: 8, build: () => v.isoWeek() },
  ksuid: { minLen: 27, maxLen: 27, build: () => v.ksuid() },
  mac: { minLen: 17, maxLen: 17, build: () => v.mac() },
  mac48: { minLen: 17, maxLen: 17, build: () => v.mac48() },
  mac64: { minLen: 23, maxLen: 23, build: () => v.mac64() },
  nanoid: { minLen: 21, maxLen: 21, build: () => v.nanoid() },
  octal: { minLen: 1, maxLen: 64, build: () => v.octal() },
  rfc_email: { minLen: 15, maxLen: 64, build: () => v.rfcEmail() },
  slug: { minLen: 2, maxLen: 32, build: () => v.slug() },
  ulid: { minLen: 26, maxLen: 26, build: () => v.ulid() },
  url: { minLen: 15, maxLen: 64, build: () => v.url() },
  uuid: { minLen: 36, maxLen: 36, build: () => v.uuid() }
} as const;

type FormatKey = keyof typeof formats;
const formatKeys = Object.keys(formats) as FormatKey[];

/**
 * Arbitrary producing a string schema for one (possibly absent) format with (possibly absent) length bounds, filtering combinations that are inherently unsatisfiable so the round-trip property holds unconditionally. The format is a parameter rather than a draw so every format is exercised on every run: drawn at random, a format with no generator could go unpicked and the property would pass without it.
 */
const stringSchemaArb = (
  formatKey: FormatKey | undefined
): fc.Arbitrary<v.GenericSchema<string>> =>
  fc
    .record({
      formatKey: fc.constant(formatKey),
      bounds: fc.option(
        fc.oneof(
          fc
            .tuple(fc.nat({ max: 64 }), fc.constant(undefined))
            .map(([min]) => ({ kind: `min` as const, min })),
          fc
            .tuple(fc.constant(undefined), fc.integer({ min: 1, max: 64 }))
            .map(([, max]) => ({ kind: `max` as const, max })),
          fc
            .tuple(fc.nat({ max: 30 }), fc.integer({ min: 1, max: 60 }))
            .filter(([min, max]) => min <= max)
            .map(([min, max]) => ({ kind: `range` as const, min, max })),
          fc.nat({ max: 32 }).map((n) => ({ kind: `exact` as const, len: n })),
          fc.constant({ kind: `nonEmpty` as const }),
          fc.constant({ kind: `empty` as const })
        ),
        { nil: undefined }
      )
    })
    .filter(({ bounds }) => {
      if (formatKey === undefined || bounds === undefined) return true;
      const fmt = formats[formatKey];
      if (bounds.kind === `empty`) return false;
      if (
        formatKey === `imei` &&
        bounds.kind === `exact` &&
        bounds.len !== 15 &&
        bounds.len !== 18
      ) {
        return false;
      }
      if (
        formatKey === `bic` &&
        bounds.kind === `exact` &&
        bounds.len !== 8 &&
        bounds.len !== 11
      ) {
        return false;
      }
      if (bounds.kind === `exact`) {
        return bounds.len >= fmt.minLen && bounds.len <= fmt.maxLen;
      }
      if (bounds.kind === `range`) {
        return bounds.min <= fmt.maxLen && bounds.max >= fmt.minLen;
      }
      if (bounds.kind === `max`) return bounds.max >= fmt.minLen;
      if (bounds.kind === `min`) return bounds.min <= fmt.maxLen;
      return true;
    })
    .map(({ bounds }) => {
      const items: StringPipeItem[] = [];
      if (formatKey) items.push(formats[formatKey].build());
      if (bounds) {
        switch (bounds.kind) {
          case `min`: {
            items.push(v.minLength(bounds.min));
            break;
          }
          case `max`: {
            items.push(v.maxLength(bounds.max));
            break;
          }
          case `range`: {
            items.push(v.minLength(bounds.min), v.maxLength(bounds.max));
            break;
          }
          case `exact`: {
            items.push(v.length(bounds.len));
            break;
          }
          case `nonEmpty`: {
            items.push(v.nonEmpty());
            break;
          }
          case `empty`: {
            items.push(v.empty());
            break;
          }
          default: {
            throw new Error(
              `Unhandled bounds: ${String(bounds satisfies never)}`
            );
          }
        }
      }
      const schema: v.GenericSchema<string> =
        items.length === 0
          ? v.string()
          : (v.pipe(v.string(), ...items) as v.GenericSchema<string>);
      return schema;
    });

describe(`mockString`, () => {
  describe(`hand-written cases`, () => {
    it.concurrent.each([
      v.string(),
      v.pipe(v.string(), v.base64()),
      v.pipe(v.string(), v.bic()),
      v.pipe(v.string(), v.creditCard()),
      v.pipe(v.string(), v.cuid2()),
      v.pipe(v.string(), v.decimal()),
      v.pipe(v.string(), v.email()),
      v.pipe(v.string(), v.emoji()),
      v.pipe(v.string(), v.empty()),
      v.pipe(v.string(), v.hexadecimal()),
      v.pipe(v.string(), v.hexColor()),
      v.pipe(v.string(), v.imei()),
      v.pipe(v.string(), v.ip()),
      v.pipe(v.string(), v.ipv4()),
      v.pipe(v.string(), v.ipv6()),
      v.pipe(v.string(), v.isoDate()),
      v.pipe(v.string(), v.isoDateTime()),
      v.pipe(v.string(), v.isoTime()),
      v.pipe(v.string(), v.isoTimeSecond()),
      v.pipe(v.string(), v.isoTimestamp()),
      v.pipe(v.string(), v.isoWeek()),
      v.pipe(v.string(), v.ksuid()),
      v.pipe(v.string(), v.mac()),
      v.pipe(v.string(), v.octal()),
      v.pipe(v.string(), v.ulid()),
      v.pipe(v.string(), v.url()),
      v.pipe(v.string(), v.uuid()),
      v.pipe(v.string(), v.minLength(4)),
      v.pipe(v.string(), v.maxLength(16)),
      v.pipe(v.string(), v.length(4)),
      v.pipe(v.string(), v.minLength(4)),
      v.pipe(v.string(), v.maxLength(16)),
      v.pipe(v.string(), v.length(4))
    ])(`should generate valid mock data (%#)`, { repeats: 5 }, (schema) => {
      const result = mockSchema(schema);
      expect(v.parse(schema, result)).toStrictEqual(result);
    });

    it.concurrent.each([
      v.object({
        email: v.pipe(v.string(), v.email()),
        uuid: v.pipe(v.string(), v.uuid()),
        uid: v.pipe(v.string(), v.uuid()),
        url: v.pipe(v.string(), v.url()),
        name: v.pipe(v.string(), v.nonEmpty()),
        date: v.pipe(v.string(), v.isoDate()),
        dateTime: v.pipe(v.string(), v.isoDateTime()),
        digits: v.pipe(v.string(), v.digits()),
        colorHex: v.pipe(v.string(), v.hexColor()),
        color: v.pipe(v.string(), v.hexColor()),
        backgroundColor: v.pipe(v.string(), v.hexColor()),
        textShadow: v.pipe(v.string(), v.hexColor()),
        textColor: v.pipe(v.string(), v.hexColor()),
        textDecorationColor: v.pipe(v.string(), v.hexColor()),
        borderColor: v.pipe(v.string(), v.hexColor()),
        borderTopColor: v.pipe(v.string(), v.hexColor()),
        borderRightColor: v.pipe(v.string(), v.hexColor()),
        borderBottomColor: v.pipe(v.string(), v.hexColor()),
        borderLeftColor: v.pipe(v.string(), v.hexColor()),
        borderBlockStartColor: v.pipe(v.string(), v.hexColor()),
        borderBlockEndColor: v.pipe(v.string(), v.hexColor()),
        borderInlineStartColor: v.pipe(v.string(), v.hexColor()),
        borderInlineEndColor: v.pipe(v.string(), v.hexColor()),
        columnRuleColor: v.pipe(v.string(), v.hexColor()),
        outlineColor: v.pipe(v.string(), v.hexColor()),
        phoneNumber: v.pipe(v.string(), v.nonEmpty()),
        username: v.pipe(v.string(), v.nonEmpty()),
        displayName: v.pipe(v.string(), v.nonEmpty()),
        discriminator: v.pipe(v.string(), v.digits(), v.length(4)),
        firstName: v.pipe(v.string(), v.nonEmpty()),
        middleName: v.pipe(v.string(), v.nonEmpty()),
        lastName: v.pipe(v.string(), v.nonEmpty()),
        fullName: v.pipe(v.string(), v.nonEmpty()),
        gender: v.pipe(v.string(), v.nonEmpty()),
        sex: v.pipe(v.string(), v.nonEmpty()),
        zodiacSign: v.pipe(v.string(), v.nonEmpty()),
        isbn: v.pipe(v.string(), v.nonEmpty()),
        iban: v.pipe(v.string(), v.nonEmpty()),
        vin: v.pipe(v.string(), v.nonEmpty()),
        vrm: v.pipe(v.string(), v.nonEmpty())
      })
    ])(
      `should generate valid mock data based on object keys (%#)`,
      { repeats: 5 },
      (schema) => {
        const result = mockSchema(schema);
        expect(v.parse(schema, result)).toStrictEqual(result);
      }
    );

    it.each([
      v.pipeAsync(v.string(), v.minLength(4)),
      v.pipeAsync(v.string(), v.maxLength(16)),
      v.pipeAsync(v.string(), v.length(4)),
      v.pipeAsync(v.string(), v.minLength(4)),
      v.pipeAsync(v.string(), v.maxLength(16)),
      v.pipeAsync(v.string(), v.length(4))
    ])(
      `should generate valid mock data with async validation (%#)`,
      { repeats: 5 },
      async (schema) => {
        const result = mockSchema(schema);
        await expect(v.parseAsync(schema, result)).resolves.toStrictEqual(
          result
        );
      }
    );
  });

  describe(`property-based`, () => {
    it.each([undefined, ...formatKeys])(
      `every mock value round-trips through Valibot's parse (format: %s)`,
      (formatKey) => {
        fc.assert(
          fc.property(stringSchemaArb(formatKey), (schema) => {
            const value = mock(schema);
            expect(v.parse(schema, value)).toBe(value);
          }),
          { numRuns: 20 }
        );
      }
    );

    it(`startsWith / endsWith / includes constraints are honored`, () => {
      fc.assert(
        fc.property(
          fc.record({
            startsW: fc.option(fc.string({ minLength: 1, maxLength: 5 })),
            endsW: fc.option(fc.string({ minLength: 1, maxLength: 5 }))
          }),
          ({ startsW, endsW }) => {
            const items: StringPipeItem[] = [];
            if (startsW !== null) {
              items.push(v.startsWith(startsW) as StringPipeItem);
            }
            if (endsW !== null) items.push(v.endsWith(endsW) as StringPipeItem);
            if (items.length === 0) return;
            const schema = v.pipe(
              v.string(),
              ...items
            ) as v.GenericSchema<string>;
            const value = mock(schema);
            expect(v.parse(schema, value)).toBe(value);
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  describe(`edge cases — substring constraints`, () => {
    it(`startsWith only: result starts with the required prefix`, () => {
      const schema = v.pipe(v.string(), v.startsWith(`pfx-`));
      for (let i = 0; i < 20; i++) {
        const result = mock(schema);
        expect(result).toMatch(/^pfx-/);
        expect(v.parse(schema, result)).toBe(result);
      }
    });

    it(`endsWith only: result ends with the required suffix`, () => {
      const schema = v.pipe(v.string(), v.endsWith(`.suffix`));
      for (let i = 0; i < 20; i++) {
        const result = mock(schema);
        expect(result.endsWith(`.suffix`)).toBe(true);
        expect(v.parse(schema, result)).toBe(result);
      }
    });

    it(`startsWith + endsWith + maxLength: enforce truncates while preserving tail`, () => {
      const schema = v.pipe(
        v.string(),
        v.startsWith(`a`),
        v.endsWith(`z`),
        v.maxLength(20)
      );
      for (let i = 0; i < 20; i++) {
        const result = mock(schema);
        expect(result.startsWith(`a`)).toBe(true);
        expect(result.endsWith(`z`)).toBe(true);
        expect(result.length).toBeLessThanOrEqual(20);
        expect(v.parse(schema, result)).toBe(result);
      }
    });

    it(`includes: result contains each required substring`, () => {
      const schema = v.pipe(v.string(), v.includes(`foo`), v.includes(`bar`));
      for (let i = 0; i < 20; i++) {
        const result = mock(schema);
        expect(result).toContain(`foo`);
        expect(result).toContain(`bar`);
        expect(v.parse(schema, result)).toBe(result);
      }
    });

    it(`excludes: result does not contain forbidden substrings (retry until satisfied)`, () => {
      const schema = v.pipe(
        v.string(),
        v.excludes(`zzzzzz`)
      ) as v.GenericSchema<string>;
      for (let i = 0; i < 20; i++) {
        const result = mock(schema);
        expect(result).not.toContain(`zzzzzz`);
        expect(v.parse(schema, result)).toBe(result);
      }
    });
  });

  describe(`edge cases — value constraints`, () => {
    it(`value: returns the exact pinned value`, () => {
      const schema = v.pipe(v.string(), v.value(`pinned`));
      for (let i = 0; i < 5; i++) {
        expect(mock(schema)).toBe(`pinned`);
      }
    });

    it(`values: returns one of the allow-list entries`, () => {
      const schema = v.pipe(v.string(), v.values([`one`, `two`, `three`]));
      const seen = new Set<string>();
      for (let i = 0; i < 50; i++) {
        seen.add(mock(schema));
      }
      for (const val of seen) {
        expect([`one`, `two`, `three`]).toContain(val);
      }
    });

    it(`values + not_values: produces an allow-list entry not in the forbidden set`, () => {
      const schema = v.pipe(
        v.string(),
        v.values([`good`, `bad`, `ugly`]),
        v.notValues([`bad`])
      );
      for (let i = 0; i < 30; i++) {
        const result = mock(schema);
        expect([`good`, `ugly`]).toContain(result);
        expect(result).not.toBe(`bad`);
      }
    });

    it(`not_value: never returns the forbidden string`, () => {
      const schema = v.pipe(
        v.string(),
        v.notValue(`forbidden-exact-value-aaa`)
      );
      for (let i = 0; i < 30; i++) {
        const result = mock(schema);
        expect(result).not.toBe(`forbidden-exact-value-aaa`);
      }
    });
  });

  describe(`edge cases — length constraints`, () => {
    it(`not_length: result length avoids the forbidden value`, () => {
      const schema = v.pipe(
        v.string(),
        v.minLength(4),
        v.maxLength(8),
        v.notLength(5),
        v.notLength(6),
        v.notLength(7)
      );
      for (let i = 0; i < 30; i++) {
        const result = mock(schema);
        expect([4, 8]).toContain(result.length);
        expect(v.parse(schema, result)).toBe(result);
      }
    });

    it(`honors an upper bound when the key-name generator overshoots it`, () => {
      // Auto-discovery maps a `text` key to `faker.lorem.text()`, whose output
      // regularly exceeds the 128-char default. `maxGraphemes(300)` has no
      // min, regex, or substring requirements, so the context looks trivially
      // satisfiable and used to skip `enforce` entirely, returning a value
      // the schema then rejected. The bound must win over the generator.
      const schema = v.object({
        text: v.pipe(v.string(), v.maxGraphemes(300))
      });
      for (let i = 0; i < 50; i++) {
        const result = mock(schema);
        expect(v.safeParse(schema, result).success).toBe(true);
      }
    });
  });

  describe(`edge cases — code point and whitespace actions`, () => {
    // Valibot 1.5 added the code point actions and 1.6 added `trimmed` / `nonTrimmed`. An action Valimock has no handler for is skipped with a warning, so its constraint goes unenforced and the mock fails the schema it was generated from.
    it.each([
      [`codePoints`, v.pipe(v.string(), v.codePoints(3))],
      [`minCodePoints`, v.pipe(v.string(), v.minCodePoints(40))],
      [`maxCodePoints`, v.pipe(v.string(), v.maxCodePoints(2))],
      [
        `notCodePoints`,
        v.pipe(
          v.string(),
          v.minCodePoints(4),
          v.maxCodePoints(5),
          v.notCodePoints(4)
        )
      ],
      // The regex lets RandExp emit edge spaces that `trimmed` must strip.
      [`trimmed`, v.pipe(v.string(), v.regex(/^ ?[a-z]{3} ?$/u), v.trimmed())],
      [`nonTrimmed`, v.pipe(v.string(), v.nonTrimmed())],
      [
        `nonTrimmed with bounds`,
        v.pipe(v.string(), v.length(4), v.nonTrimmed())
      ]
    ])(`%s: every mock passes the schema without warnings`, (_, schema) => {
      const { mock: warnMock, warnings } = captureWarnings();
      for (let i = 0; i < 30; i++) {
        const result = warnMock(schema);
        expect(v.parse(schema, result)).toBe(result);
      }
      expect(warnings).toStrictEqual([]);
    });
  });

  describe(`edge cases — size units on non-ASCII content`, () => {
    // Valibot counts bytes, code points and graphemes, not `.length`. For emoji or accented text the four differ, so measuring everything as `.length` rejects valid values (an emoji is two code units but one grapheme) or splits a surrogate pair when truncating.
    it.each([
      [
        `emoji with graphemes(1)`,
        v.pipe(v.string(), v.emoji(), v.graphemes(1))
      ],
      [
        `maxBytes with maxGraphemes, the Lexicon shape`,
        v.pipe(
          v.string(),
          v.regex(/^(?:😀|é|a){1,100}$/u),
          v.maxBytes(40),
          v.maxGraphemes(30)
        )
      ],
      [
        `exact graphemes over surrogate pairs`,
        v.pipe(v.string(), v.regex(/^(?:😀|é){30,60}$/u), v.graphemes(30))
      ],
      [
        `code point bounds over surrogate pairs`,
        v.pipe(
          v.string(),
          v.regex(/^(?:😀){3,10}$/u),
          v.minCodePoints(3),
          v.maxCodePoints(5)
        )
      ]
    ])(`%s`, (_, schema) => {
      expectValidWithoutWarnings(schema);
    });
  });

  describe(`edge cases — nonTrimmed with other constraints`, () => {
    // `nonTrimmed` needs whitespace at either end, so a prefix or suffix that owns one edge should push it to the other edge, and tight length bounds should replace a character rather than give up.
    it.each([
      [`startsWith`, v.pipe(v.string(), v.startsWith(`a`), v.nonTrimmed())],
      [`endsWith`, v.pipe(v.string(), v.endsWith(`z`), v.nonTrimmed())],
      [
        `startsWith and an exact length`,
        v.pipe(v.string(), v.startsWith(`a`), v.length(3), v.nonTrimmed())
      ],
      [`a pinned value`, v.pipe(v.string(), v.value(` x `), v.nonTrimmed())],
      [
        `a regex allowing a trailing space`,
        v.pipe(v.string(), v.regex(/^[a-z]{2,5} ?$/u), v.nonTrimmed())
      ]
    ])(`%s`, (_, schema) => {
      expectValidWithoutWarnings(schema);
    });

    // When no value can satisfy the pipe the mock must say so instead of returning something the schema rejects.
    it.each([
      [
        `startsWith and endsWith own both edges`,
        v.pipe(v.string(), v.startsWith(`a`), v.endsWith(`z`), v.nonTrimmed())
      ],
      [
        `a pinned value without whitespace`,
        v.pipe(v.string(), v.value(`x`), v.nonTrimmed())
      ],
      [`trimmed`, v.pipe(v.string(), v.trimmed(), v.nonTrimmed())]
    ])(`%s: warns`, (_, schema) => {
      expectUnsatisfiableWarning(schema);
    });
  });

  describe(`edge cases — string transformations`, () => {
    // Valimock returns the pipe's output, and `parse` must hand that value back unchanged, so a mock for a transforming pipe has to be a value the transformation leaves alone: lowercase for `toLowerCase`, already snake_case for `toSnakeCase`, and so on.
    it.each([
      [`trim`, v.pipe(v.string(), v.regex(/^ ?[a-z]{3} ?$/u), v.trim())],
      [
        `trimStart`,
        v.pipe(v.string(), v.regex(/^ ?[a-z]{3}$/u), v.trimStart())
      ],
      [`trimEnd`, v.pipe(v.string(), v.regex(/^[a-z]{3} ?$/u), v.trimEnd())],
      [
        `toLowerCase on a format`,
        v.pipe(v.string(), v.email(), v.toLowerCase())
      ],
      [
        `toUpperCase with padding`,
        v.pipe(v.string(), v.minLength(10), v.toUpperCase())
      ],
      [
        `normalize`,
        v.pipe(v.string(), v.examples([`café`]), v.normalize(`NFD`))
      ],
      [
        `toSnakeCase`,
        v.pipe(v.string(), v.examples([`Hello World`]), v.toSnakeCase())
      ],
      [
        `toCamelCase`,
        v.pipe(v.string(), v.examples([`Hello World`]), v.toCamelCase())
      ],
      [
        `toKebabCase`,
        v.pipe(v.string(), v.examples([`Hello World`]), v.toKebabCase())
      ],
      [`toPascalCase`, v.pipe(v.string(), v.toPascalCase())],
      [`toMinValue`, v.pipe(v.string(), v.toMinValue(`m`))],
      [`toMaxValue`, v.pipe(v.string(), v.toMaxValue(`c`))]
    ])(`%s`, (_, schema) => {
      expectValidWithoutWarnings(schema);
    });

    it(`a transformation that contradicts a validation warns`, () => {
      expectUnsatisfiableWarning(
        v.pipe(v.string(), v.startsWith(`A`), v.toLowerCase())
      );
    });
  });

  describe(`edge cases — lexicographic bounds`, () => {
    // `minValue` and friends accept strings and compare them lexicographically; a random word lands on the wrong side about half the time.
    it.each([
      [`minValue`, v.pipe(v.string(), v.minValue(`m`))],
      [`gtValue`, v.pipe(v.string(), v.gtValue(`zz`))],
      [`maxValue`, v.pipe(v.string(), v.maxValue(`c`))],
      [`ltValue`, v.pipe(v.string(), v.ltValue(`c`))],
      [`a narrow range`, v.pipe(v.string(), v.minValue(`c`), v.ltValue(`d`))]
    ])(`%s`, (_, schema) => {
      expectValidWithoutWarnings(schema);
    });
  });

  describe(`edge cases — word actions on their own`, () => {
    // Without a max, `minWords` asked faker for up to MAX_SAFE_INTEGER words and threw; `notWords` alone was never checked.
    it.each([
      [`minWords`, v.pipe(v.string(), v.minWords(`en`, 3))],
      [`notWords`, v.pipe(v.string(), v.notWords(`en`, 1))]
    ])(`%s`, (_, schema) => {
      expectValidWithoutWarnings(schema);
    });
  });

  describe(`edge cases — pinned and example values`, () => {
    it(`examples are used as the generated value`, () => {
      // Valibot stores examples on `examples`, so reading `requirement` never found them.
      const schema = v.pipe(v.string(), v.examples([`first`, `second`]));
      for (let i = 0; i < 20; i++) {
        expect([`first`, `second`]).toContain(mock(schema));
      }
    });

    it(`values picks an entry the rest of the pipe accepts`, () => {
      expectValidWithoutWarnings(
        v.pipe(v.string(), v.values([`a`, `long enough`]), v.minLength(3))
      );
    });

    it(`a pinned value the pipe rejects warns`, () => {
      expectUnsatisfiableWarning(
        v.pipe(v.string(), v.value(`x`), v.minLength(5))
      );
    });
  });

  describe(`edge cases — stringMap override`, () => {
    it(`stringMap entry is invoked when keyName matches`, () => {
      const customMock = vi.fn<() => string>(() => `CUSTOM-VALUE`);
      const mockWithMap = new Valimock({
        onWarn: () => {},
        stringMap: { customField: customMock }
      }).mock;

      const objSchema = v.object({ customField: v.string() });
      const result = mockWithMap(objSchema as never) as { customField: string };
      expect(result.customField).toBe(`CUSTOM-VALUE`);
      expect(customMock).toHaveBeenCalledWith();
    });

    it(`stringMap overrides format generators by key name`, () => {
      const schema = v.object({ email: v.pipe(v.string(), v.email()) });
      const mockWithMap = new Valimock({
        onWarn: () => {},
        stringMap: { email: () => `override@example.com` }
      }).mock;
      const result = mockWithMap(schema as never) as { email: string };
      expect(result.email).toBe(`override@example.com`);
    });
  });

  describe(`edge cases — diagnostics`, () => {
    it(`onWarn fires when retry budget is exhausted on impossible constraints`, () => {
      const { mock: warnMock, warnings } = captureWarnings();
      // Inherently unsatisfiable: length(3) + email() (no valid email fits in 3 chars).
      const schema = v.pipe(v.string(), v.email(), v.length(3));
      warnMock(schema);
      expect(warnings.some((w) => w.includes(`Could not satisfy`))).toBe(true);
    });
  });
});
