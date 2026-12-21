import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import * as v from "valibot";
import { Valimock } from "../Valimock.js";
import { captureWarnings } from "./helpers/captureWarnings.js";

const mockSchema = new Valimock({ onWarn: () => {} }).mock;

describe(`mockArray`, () => {
  describe(`hand-written cases`, () => {
    it.concurrent.each([
      v.array(v.string()),
      v.array(v.number()),
      v.array(
        v.union([
          v.pipe(v.string(), v.url()),
          v.pipe(v.number(), v.maxValue(20), v.integer())
        ])
      ),
      v.pipe(v.array(v.string()), v.empty()),
      v.pipe(v.array(v.string()), v.minLength(2)),
      v.pipe(v.array(v.string()), v.maxLength(10)),
      v.pipe(v.array(v.string()), v.length(5))
    ])(`should generate valid mock data (%#)`, { repeats: 5 }, (schema) => {
      const result = mockSchema(schema);
      expect(v.parse(schema, result)).toStrictEqual(result);
    });

    it.each([
      v.arrayAsync(v.string()),
      v.arrayAsync(v.number()),
      v.arrayAsync(
        v.union([
          v.pipe(v.string(), v.url()),
          v.pipe(v.number(), v.maxValue(20), v.integer())
        ])
      ),
      v.pipeAsync(v.arrayAsync(v.string()), v.empty()),
      v.pipeAsync(v.arrayAsync(v.string()), v.minLength(2)),
      v.pipeAsync(v.arrayAsync(v.string()), v.maxLength(10)),
      v.pipeAsync(v.arrayAsync(v.string()), v.length(5))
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

  describe(`includes`, () => {
    // Without the element a mock fails its own schema, whatever its length.
    it.each([
      v.pipe(v.array(v.string()), v.includes(`admin`)),
      v.pipe(v.array(v.string()), v.includes(`admin`), v.length(1)),
      v.pipe(v.array(v.string()), v.includes(`admin`), v.length(4)),
      v.pipe(v.array(v.string()), v.minLength(3), v.includes(`admin`)),
      v.pipe(v.array(v.string()), v.includes(`admin`), v.maxLength(2)),
      v.pipe(v.array(v.string()), v.nonEmpty(), v.includes(`admin`)),
      // More required elements than the default length range holds.
      v.pipe(
        v.array(v.number()),
        ...([1, 2, 3, 4, 5, 6, 7].map((n) => v.includes(n)) as [
          v.IncludesAction<number[], number, undefined>
        ])
      ),
      // The same requirement twice needs one element, not two.
      v.pipe(
        v.array(v.string()),
        v.includes(`a`),
        v.includes(`a`),
        v.length(1)
      ),
      v.pipeAsync(v.arrayAsync(v.string()), v.includes(`admin`))
    ] as (v.GenericSchema | v.GenericSchemaAsync)[])(
      `contains the required elements within the length bounds (%#)`,
      { repeats: 20 },
      async (schema) => {
        const { mock, warnings } = captureWarnings();
        const result = mock(schema);
        await expect(v.parseAsync(schema, result)).resolves.toStrictEqual(
          result
        );
        expect(warnings).toEqual([]);
      }
    );

    it(`still mocks the other elements from the item schema`, () => {
      const schema = v.pipe(
        v.array(v.picklist([`a`, `b`])),
        v.includes(`a`),
        v.length(20)
      );
      expect(new Set(new Valimock({ seed: 1 }).mock(schema))).toEqual(
        new Set([`a`, `b`])
      );
    });

    it.each([
      [v.pipe(v.array(v.string()), v.empty(), v.includes(`a`)), `includes`],
      [
        v.pipe(v.array(v.string()), v.maxLength(0), v.includes(`a`)),
        `includes`
      ],
      [
        v.pipe(
          v.array(v.string()),
          v.length(1),
          v.includes(`a`),
          v.includes(`b`)
        ),
        `includes`
      ],
      [
        v.pipe(v.array(v.string()), v.minLength(5), v.maxLength(2)),
        `min_length`
      ]
    ])(
      `a contradictory pipe warns with the action it fails (%#)`,
      (schema, type) => {
        const { mock, warnings } = captureWarnings();
        expect(v.safeParse(schema, mock(schema)).success).toBe(false);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(`fails: ${type}`);
      }
    );

    it(`warns when the item schema rejects or replaces the required element`, () => {
      const { mock, warnings } = captureWarnings();
      mock(v.pipe(v.array(v.pipe(v.string(), v.uuid())), v.includes(`a`)));
      mock(
        v.pipe(v.array(v.pipe(v.string(), v.toLowerCase())), v.includes(`A`))
      );
      expect(warnings).toEqual([
        expect.stringContaining(`includes(a)`),
        expect.stringContaining(`includes(A)`)
      ]);
    });
  });

  describe(`property-based`, () => {
    /**
     * Element schemas: simple primitives so the property focuses on array-level
     * constraints (length bounds). The element types are covered by their own
     * property tests.
     */
    const elementSchemaArb = fc.oneof(
      fc.constant(v.string()),
      fc.constant(v.number())
    );

    const arraySchemaArb: fc.Arbitrary<v.GenericSchema<unknown[]>> =
      elementSchemaArb.chain((elem) =>
        fc.oneof(
          fc.constant(v.array(elem) as unknown as v.GenericSchema<unknown[]>),

          // Inclusive bounds.
          fc
            .tuple(fc.nat({ max: 5 }), fc.integer({ min: 0, max: 10 }))
            .map(
              ([lo, range]) =>
                v.pipe(
                  v.array(elem),
                  v.minLength(lo),
                  v.maxLength(lo + range)
                ) as unknown as v.GenericSchema<unknown[]>
            ),

          // Exact length.
          fc
            .nat({ max: 10 })
            .map(
              (n) =>
                v.pipe(
                  v.array(elem),
                  v.length(n)
                ) as unknown as v.GenericSchema<unknown[]>
            ),

          // Empty.
          fc.constant(
            v.pipe(v.array(elem), v.empty()) as unknown as v.GenericSchema<
              unknown[]
            >
          ),

          // Non-empty (with a sensible upper bound).
          fc.constant(
            v.pipe(
              v.array(elem),
              v.nonEmpty(),
              v.maxLength(5)
            ) as unknown as v.GenericSchema<unknown[]>
          )
        )
      );

    it(`every mock value round-trips through Valibot's parse`, () => {
      fc.assert(
        fc.property(arraySchemaArb, (schema) => {
          const result = mockSchema(schema);
          expect(v.parse(schema, result)).toEqual(result);
        }),
        { numRuns: 200 }
      );
    });

    it(`array of strings with length constraints round-trips`, () => {
      // Composite check: array element is itself a constrained string. This
      // catches regressions in element generation when wrapped by array bounds.
      const schema = v.pipe(
        v.array(v.string()),
        v.minLength(1),
        v.maxLength(3)
      );
      fc.assert(
        fc.property(fc.constant(schema), (s) => {
          const result = mockSchema(s);
          expect(v.parse(s, result)).toEqual(result);
        }),
        { numRuns: 50 }
      );
    });
  });
});
