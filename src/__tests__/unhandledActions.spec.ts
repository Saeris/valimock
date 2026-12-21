import { describe, expect, it } from "vite-plus/test";
import * as v from "valibot";
import { captureWarnings } from "./helpers/captureWarnings.js";

const change = v.transform((value: unknown) => [value]);

/** One schema of every type that mocks to a value and can start a pipe. */
const schemas: (v.GenericSchema | v.GenericSchemaAsync)[] = [
  v.any(),
  v.array(v.string()),
  v.bigint(),
  v.blob(),
  v.boolean(),
  v.date(),
  v.enum({ a: `a` }),
  v.exactOptional(v.string()),
  v.file(),
  v.function(),
  v.instance(Map),
  v.intersect([v.object({}), v.object({})]),
  v.lazy(() => v.string()),
  v.literal(`a`),
  v.looseObject({}),
  v.looseTuple([]),
  v.map(v.string(), v.string()),
  v.nan(),
  v.nonNullable(v.string()),
  v.nonNullish(v.string()),
  v.nonOptional(v.string()),
  v.null(),
  v.nullable(v.string()),
  v.nullish(v.string()),
  v.number(),
  v.object({}),
  v.objectWithRest({}, v.string()),
  v.optional(v.string()),
  v.picklist([`a`]),
  v.promise(),
  v.record(v.string(), v.string()),
  v.set(v.string()),
  v.strictObject({}),
  v.strictTuple([]),
  v.string(),
  v.symbol(),
  v.tuple([]),
  v.tupleWithRest([], v.string()),
  v.undefined(),
  v.undefinedable(v.string()),
  v.unionAsync([v.string()]),
  v.unknown(),
  v.variant(`type`, [v.object({ type: v.literal(`a`) })]),
  v.void()
];
const cases = schemas.map((schema) => [schema.type, schema] as const);

describe(`actions Valimock cannot handle`, () => {
  // The mock is meant to be the pipe's output. A transformation Valimock skips makes `parse` return something else, or reject the mock, so skipping it has to be reported like a skipped validation is.
  it.each(cases)(
    `%s: a transformation warns once, naming the schema and the action`,
    (type, schema) => {
      const { mock, warnings } = captureWarnings();
      mock(v.pipeAsync(schema, change));
      expect(warnings).toEqual([`Unhandled ${type} transformation: transform`]);
    }
  );

  it.each(cases)(`%s: a validation warns the same way`, (type, schema) => {
    const { mock, warnings } = captureWarnings();
    mock(
      v.pipeAsync(
        schema,
        v.rawCheck(() => {})
      )
    );
    expect(warnings).toEqual([`Unhandled ${type} validation: raw_check`]);
  });

  it(`a guard warns although Valibot types it as a transformation`, () => {
    const { mock, warnings } = captureWarnings();
    mock(
      v.pipe(
        v.string(),
        v.guard((value): value is `a` => value === `a`)
      )
    );
    expect(warnings).toEqual([`Unhandled string transformation: guard`]);
  });

  it(`a transformation inside a nested pipe or an object entry warns`, () => {
    const { mock, warnings } = captureWarnings();
    mock(
      v.object({ a: v.pipe(v.pipe(v.string(), v.toNumber()), v.minValue(1)) })
    );
    expect(warnings).toEqual([`Unhandled string transformation: to_number`]);
  });

  it(`throwOnUnknownType covers schema types, not actions`, () => {
    const { mock, warnings } = captureWarnings({ throwOnUnknownType: true });
    mock(
      v.pipe(
        v.number(),
        v.transform((n) => n + 1)
      )
    );
    mock(
      v.pipe(
        v.number(),
        v.check(() => false)
      )
    );
    expect(warnings).toHaveLength(2);
  });
});

describe(`actions that leave the mock valid`, () => {
  // `brand` and `readonly` are on most real schemas; a warning for them would bury the ones that matter.
  it.each(cases)(`%s: type-only actions are silent`, (_type, schema) => {
    const { mock, warnings } = captureWarnings();
    mock(
      v.pipeAsync(
        schema,
        v.brand(`b`),
        v.flavor(`f`),
        v.readonly(),
        v.title(`t`),
        v.description(`d`),
        v.metadata({ a: 1 })
      )
    );
    expect(warnings).toEqual([]);
  });

  it.each([
    v.pipe(v.string(), v.toString()),
    v.pipe(v.number(), v.toNumber()),
    v.pipe(v.bigint(), v.toBigint()),
    v.pipe(v.date(), v.toDate())
  ])(`converting a value to the type it has is silent (%#)`, (schema) => {
    const { mock, warnings } = captureWarnings();
    const result = mock(schema);
    expect(v.parse(schema, result)).toEqual(result);
    expect(warnings).toEqual([]);
  });

  it(`a sync union is silent when its mock survives the pipe`, () => {
    const { mock, warnings } = captureWarnings();
    const schema = v.pipe(
      v.union([v.string(), v.number()]),
      v.check((value) => typeof value === `number`)
    );
    expect(mock(schema)).toBeTypeOf(`number`);
    expect(warnings).toEqual([]);
  });

  it(`args and returns are silent, and calls return a value the returns schema accepts`, () => {
    const { mock, warnings } = captureWarnings();
    const schema = v.pipe(
      v.function(),
      v.args(v.tuple([v.string()])),
      v.returns(v.pipe(v.number(), v.minValue(3)))
    );
    // `parse` wraps the mock, so a mock that ignored `returns` would throw here.
    expect(v.parse(schema, mock(schema))(`a`)).toBeGreaterThanOrEqual(3);
    expect(warnings).toEqual([]);
  });
});
