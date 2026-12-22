/* eslint-disable @typescript-eslint/class-methods-use-this */

/* eslint-disable @typescript-eslint/unbound-method */
import { faker as defaultFaker, type Faker } from "@faker-js/faker";
import * as v from "valibot";
import { generateArray } from "./schemas/array.js";
import { generateBigint } from "./schemas/bigint.js";
import { generateBlob } from "./schemas/blob.js";
import { generateChoice } from "./schemas/choice.js";
import { generateDate } from "./schemas/date.js";
import { generateFile } from "./schemas/file.js";
import { generateFunction } from "./schemas/function.js";
import { generateIntersect } from "./schemas/intersect.js";
import { generateMap } from "./schemas/map.js";
import { generateNumber } from "./schemas/number/generateNumber.js";
import { generateObject } from "./schemas/object.js";
import { generateRecord } from "./schemas/record.js";
import { generateSet } from "./schemas/set.js";
import { actionHandlers } from "./schemas/string/actionHandlers.js";
import { formatGenerators } from "./schemas/string/formatGenerators.js";
import { generateString } from "./schemas/string/generateString.js";
import type {
  ActionHandler,
  FormatGenerator,
  StringContext
} from "./schemas/string/types.js";
import { generateTuple } from "./schemas/tuple.js";
import { generateUnion } from "./schemas/union.js";
import { generateVariant } from "./schemas/variant.js";
import { walkPipe } from "./utils/walkPipe.js";
import { unhandledAction } from "./utils/warnings.js";
import type {
  Schema,
  SchemaMaybeWithPipe,
  SyncSchema,
  MaybeRequiredSchema,
  RequiredSchema
} from "./types.js";

export class MockError extends Error {
  constructor(public typeName?: string) {
    super(`Unable to generate a mock value for schema ${typeName}.`);
  }
}

export type FakerFunction = (
  ...args: unknown[]
) => Date | boolean | number | string;

export type MockeryMapper = (
  keyName: string,
  fakerInstance: Faker
) => FakerFunction | undefined;

/**
 * The constraint state a string action handler reads and writes. Re-exported
 * so `stringActions` and `stringFormats` entries can be typed without
 * reaching into `src/`.
 */
export type { StringContext };

/**
 * A `stringActions` entry: runs for every pipe action whose `type` matches
 * its key and records what the action means on the context, usually by
 * naming a format (`ctx.format = "did"`) for a `stringFormats` generator.
 */
export type StringActionHandler = ActionHandler;

/**
 * A `stringFormats` entry: produces a string for the format name a handler
 * recorded in `ctx.format`.
 */
export type StringFormatGenerator = FormatGenerator;

/**
 * Mocks a schema with the same instance and options as the current call.
 * Passed to `customMocks` entries so container schemas can recurse.
 */
export type MockFunction = (
  schema: v.GenericSchema | v.GenericSchemaAsync,
  keyName?: string
) => unknown;

export interface ValimockOptions {
  /**
   * Faker class instance for mocking
   */
  faker: Faker;

  /**
   * Set a seed for random generation
   */
  seed?: number[] | number;

  /**
   * Set to true to throw an exception instead of returning undefined when encountering an unknown Schema type
   */
  throwOnUnknownType: boolean;

  /**
   * Note: callback functions are not called with any
   * parameters at this time.
   */
  stringMap?: Record<string, (...args: any[]) => string>;

  /**
   * Handlers for string pipe actions, keyed by action `type`. Merged over the
   * built-in registry, so they can add support for actions from other
   * libraries (`did`, `handle`, ...) or override a built-in one. A handler
   * records what it learned on the `StringContext`, typically by setting
   * `ctx.format` to a name that `stringFormats` knows how to generate.
   */
  stringActions?: Record<string, StringActionHandler>;

  /**
   * Generators for string formats, keyed by the format name a handler stores
   * in `ctx.format`. Merged over the built-in registry.
   */
  stringFormats?: Record<string, StringFormatGenerator>;

  /**
   * @deprecated Will be removed in a future major. The string mocking pipeline now
   * resolves Faker methods directly from a property name and via the action
   * registry in `src/string/`. To extend mock generation, prefer adding entries
   * to `stringMap` or contributing an action handler upstream.
   *
   * When a `mockeryMapper` is provided, it is consulted before Faker auto-discovery
   * for backwards compatibility and a one-time deprecation warning is emitted.
   */
  mockeryMapper: MockeryMapper;

  /**
   * Sink for non-fatal diagnostic messages: unhandled Valibot actions, retry-budget
   * exhaustion, and previously silently swallowed errors from `#mock`. Defaults to
   * `console.warn`. Set to `() => {}` to silence.
   */
  onWarn: (message: string) => void;

  /**
   * Mock generators keyed by schema `type`, consulted before every built-in
   * mocker. Use them for schema types Valimock does not support (such as
   * `custom`) or to override a built-in one.
   *
   * Each entry receives the schema, the options of the instance, and a
   * `mock` function bound to the same instance for recursing into nested
   * schemas, so container types never need a second `Valimock`.
   */
  customMocks: Record<
    string,
    (
      schema: v.GenericSchema | v.GenericSchemaAsync,
      options?: ValimockOptions,
      mock?: MockFunction
    ) => unknown
  >;

  /**
   * How many entries to create for records
   */
  recordKeysLength: number;

  /**
   * How many entries to create for Maps
   */
  mapEntriesLength: number;

  /**
   * When true, the Valimock instance tracks per-call counters exposed via
   * `valimock.instrumentation`. The counters catch catastrophic performance
   * regressions (e.g. the v1.5.0 eager-recursion bug, where wrapper handlers
   * descended into every branch of a schema regardless of which branch the
   * random roll picked, exploding `#mock` call counts by 100x+).
   *
   * Off by default — the instrumentation has a measurable hot-path cost
   * (one branch + one increment per `#mock` call) that production users
   * shouldn't pay. Enable in test suites that assert on call-count ceilings.
   */
  instrument: boolean;
}

/**
 * Counters exposed by `valimock.instrumentation` when `options.instrument`
 * is true. Reset via `valimock.resetInstrumentation()`.
 */
export interface ValimockInstrumentation {
  /**
   * Total `#mock` invocations since the last reset (or construction).
   * A healthy `mock(complexSchema)` produces tens to low hundreds of calls;
   * eager-recursion bugs produce thousands.
   */
  mockCalls: number;
  /**
   * Peak recursion depth reached during any single `#mock` chain since
   * the last reset. Catches unbounded recursion that doesn't necessarily
   * inflate `mockCalls` (e.g. a self-referencing schema that descends
   * deep on one path before terminating).
   */
  maxDepth: number;
}

const isNestedRequired = (
  val: Schema | SyncSchema
): val is RequiredSchema<typeof val> =>
  Object.hasOwn(val, `expects`) &&
  ![`!null`, `(!null & !undefined)`, `!undefined`].includes(val.expects) &&
  Object.hasOwn(val, `wrapped`);

/** Schema types whose generator reads the pipe itself. */
const READS_OWN_PIPE = new Set([
  `array`,
  `bigint`,
  `blob`,
  `boolean`,
  `date`,
  `enum`,
  `file`,
  `function`,
  `loose_object`,
  `loose_tuple`,
  `map`,
  `number`,
  `object`,
  `object_with_rest`,
  `picklist`,
  `record`,
  `set`,
  `strict_object`,
  `strict_tuple`,
  `tuple`,
  `tuple_with_rest`
]);

export class Valimock {
  options: ValimockOptions = {
    faker: defaultFaker,
    seed: undefined,
    throwOnUnknownType: false,
    stringMap: undefined,
    recordKeysLength: 1,
    mapEntriesLength: 1,
    instrument: false,
    customMocks: {},
    // oxlint-disable-next-line no-console -- documented default of the public `onWarn` option; callers redirect or silence it by passing their own sink
    onWarn: (message: string): void => console.warn(`[valimock] ${message}`),
    // oxlint-disable-next-line typescript/no-deprecated -- default implementation of the deprecated `mockeryMapper` option, kept for backwards compatibility until the next major
    mockeryMapper: (
      keyName: string | undefined,
      fakerInstance: Faker
    ): FakerFunction | undefined => {
      const keyToFnMap: Record<string, FakerFunction> = {
        image: (): string => fakerInstance.image.url(),
        imageurl: (): string => fakerInstance.image.url(),
        number: (): number => fakerInstance.number.int(),
        float: (): number => fakerInstance.number.float(),
        hexadecimal: (): string => fakerInstance.number.hex(),
        uuid: (): string => fakerInstance.string.uuid(),
        boolean: (): boolean => fakerInstance.datatype.boolean(),
        city: (): string => fakerInstance.location.city()
      };

      if (typeof keyName === `string` && keyName.toLowerCase() in keyToFnMap) {
        return keyToFnMap[keyName.toLowerCase()];
      }
    }
  };

  /** Set once per instance the first time the deprecated `mockeryMapper` is invoked. */
  #mockeryMapperWarned = false;

  /** Map view of `#schemas` for O(1) dispatch in the hot `#mock` path. */
  #schemaHandlers!: Map<string, (schema: never) => unknown>;
  /** Set view of `options.customMocks` keys; refreshed when options change. */
  #customMockTypes!: Set<string>;

  /** Active recursion depth in `#mock` — incremented on entry, decremented on exit. */
  #depth = 0;
  /** Backing storage for `instrumentation`. Only mutated when `options.instrument` is true. */
  #instrumentation: ValimockInstrumentation = { mockCalls: 0, maxDepth: 0 };

  /** Built-in string action handlers with `options.stringActions` merged over them. */
  #stringActionHandlers!: Record<string, ActionHandler>;
  /** Built-in string format generators with `options.stringFormats` merged over them. */
  #stringFormatGenerators!: Record<string, FormatGenerator>;

  constructor(options?: Partial<ValimockOptions>) {
    Object.assign(this.options, options);
    this.#schemaHandlers = new Map(Object.entries(this.#schemas));
    this.#customMockTypes = new Set(Object.keys(this.options.customMocks));
    // Merge once here rather than per string, since string generation is the
    // hottest path in the library.
    this.#stringActionHandlers = this.options.stringActions
      ? { ...actionHandlers, ...this.options.stringActions }
      : actionHandlers;
    this.#stringFormatGenerators = this.options.stringFormats
      ? { ...formatGenerators, ...this.options.stringFormats }
      : formatGenerators;
  }

  /**
   * Per-call counters tracked when `options.instrument` is true. Returns
   * `undefined` when instrumentation is off so consumers don't accidentally
   * read stale zeros and assume the suite is clean.
   */
  get instrumentation(): ValimockInstrumentation | undefined {
    return this.options.instrument ? { ...this.#instrumentation } : undefined;
  }

  /** Reset instrumentation counters to zero. No-op when `instrument` is off. */
  resetInstrumentation = (): void => {
    this.#instrumentation.mockCalls = 0;
    this.#instrumentation.maxDepth = 0;
  };

  /**
   * Memoization cache for `#getValidEnumValues`. Enum objects are stable
   * references — schema definitions hold the same `MyEnum` object across
   * every `#mockEnum` call, so the keys/values strip is computed once per
   * distinct enum.
   *
   * A `WeakMap` lets GC reclaim entries when the enum object becomes
   * unreachable (e.g. an enum declared inside a `describe` block goes out
   * of scope when the block exits) — important so the cache doesn't grow
   * unboundedly across long test runs.
   */
  #validEnumValuesCache = new WeakMap<v.Enum, Array<number | string>>();

  #getValidEnumValues = (obj: v.Enum): Array<number | string> => {
    const cached = this.#validEnumValuesCache.get(obj);
    if (cached) return cached;
    const computed = Object.values(
      Object.entries(obj).reduce<Record<string, number | string>>(
        (hash, [key, value]) =>
          typeof obj[value] === `number`
            ? hash
            : Object.assign(hash, { [key]: value }),
        {}
      )
    );
    this.#validEnumValuesCache.set(obj, computed);
    return computed;
  };

  mock = <T extends Schema>(schema: T): v.InferOutput<typeof schema> => {
    // Seed once per top-level call. Seeding inside `#mock` would reset the
    // PRNG before every nested value, so sibling fields with the same schema
    // would all receive the same mock.
    if (this.options.seed !== undefined) {
      this.options.faker.seed(this.options.seed);
    }
    return this.#mock(schema);
  };

  #mock = <T extends Schema>(
    schema: T,
    keyName?: string
  ): v.InferOutput<typeof schema> => {
    // Instrumentation guard: a single branch + two increments when on,
    // zero overhead when off. The guard sits ahead of the work so the
    // catch block below doesn't need to know about it.
    if (this.options.instrument) {
      this.#instrumentation.mockCalls++;
      this.#depth++;
      if (this.#depth > this.#instrumentation.maxDepth) {
        this.#instrumentation.maxDepth = this.#depth;
      }
    }
    try {
      // `customMocks` is consulted BEFORE every built-in path (including the
      // string fast-path below) so callers can override Valimock's behavior
      // for any schema type. Common use: `customMocks: { any: () => undefined }`
      // to opt out of `#mockAny`'s random concrete-value generation when
      // downstream tests were written against schemas where `v.any()` fields
      // are expected to stay absent. Callers who register `customMocks.string`
      // forfeit keyName-based string routing inside their override — that's a
      // deliberate trade for full overridability.
      // Hot-path dispatch: prefer the precomputed Map / Set lookups over
      // `Object.keys(...).includes(...)`. `#mock` is the most-trafficked
      // method in the library — on a 50-field self-referencing schema this
      // can fire 5,000+ times per top-level `mock()` call.
      if (this.#customMockTypes.has(schema.type)) {
        return this.options.customMocks[schema.type](
          schema,
          this.options,
          this.#mock
        );
      }
      if (
        v.isOfType<
          `string`,
          | Schema
          | SchemaMaybeWithPipe<
              v.StringSchema<v.ErrorMessage<v.StringIssue> | undefined>
            >
        >(`string`, schema)
      ) {
        return this.#mockString(schema, keyName);
      }
      const handler = this.#schemaHandlers.get(schema.type);
      if (handler) {
        // A sync union parses its mock with the whole pipe, so it needs no notice.
        if (
          `pipe` in schema &&
          !READS_OWN_PIPE.has(schema.type) &&
          (schema.type !== `union` || schema.async)
        ) {
          walkPipe(schema, undefined, {}, (type, kind) =>
            this.options.onWarn(unhandledAction(schema.type, type, kind))
          );
        }
        // The handler map is type-erased to `(schema: never) => unknown` so
        // handlers with different concrete schema types share one value type;
        // the dispatch boundary requires `as never` to satisfy that parameter.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
        return handler(schema as never);
      }
      if (this.options.throwOnUnknownType) {
        throw new MockError(schema.type);
      }
      // Schemas like `v.custom(...)` validate via an arbitrary user predicate
      // we can't introspect, so we have no general way to produce a satisfying
      // value. Surface that explicitly (Rule 12 — fail loud) so callers can
      // route the case via `customMocks` instead of silently receiving undefined.
      this.options.onWarn(
        `No built-in mocker for schema type \`${schema.type}\`. ` +
          `Provide a \`customMocks.${schema.type}\` entry, set \`throwOnUnknownType: true\` to surface this as an error, ` +
          `or restructure the schema. Returning \`undefined\`.`
      );
    } catch (err) {
      if (err instanceof MockError) {
        throw err;
      }

      this.options.onWarn(
        `Mock generation failed for schema type \`${schema.type}\`: ${String(err)}`
      );
    } finally {
      // Always decrement so depth stays balanced across throws, returns, and
      // the silent-undefined unknown-type path. The guard mirrors the entry
      // increment so production paths stay zero-overhead.
      if (this.options.instrument) this.#depth--;
    }
  };

  #mockArray = <
    TSchema extends
      | v.ArraySchema<SyncSchema, v.ErrorMessage<v.ArrayIssue> | undefined>
      | v.ArraySchemaAsync<Schema, v.ErrorMessage<v.ArrayIssue> | undefined> =
      | v.ArraySchema<SyncSchema, v.ErrorMessage<v.ArrayIssue> | undefined>
      | v.ArraySchemaAsync<Schema, v.ErrorMessage<v.ArrayIssue> | undefined>
  >(
    schema: SchemaMaybeWithPipe<TSchema>
  ): v.InferOutput<TSchema> =>
    generateArray(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn,
      mockItem: (item) => this.#mock(item)
    });

  #mockBigint = (
    schema: SchemaMaybeWithPipe<
      v.BigintSchema<v.ErrorMessage<v.BigintIssue> | undefined>
    >
  ): v.InferOutput<typeof schema> =>
    generateBigint(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn
    });

  #mockBoolean = (
    schema: SchemaMaybeWithPipe<
      v.BooleanSchema<v.ErrorMessage<v.BooleanIssue> | undefined>
    >
  ): v.InferOutput<typeof schema> =>
    generateChoice(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn,
      choices: [true, false]
    });

  #mockDate = (
    schema: SchemaMaybeWithPipe<
      v.DateSchema<v.ErrorMessage<v.DateIssue> | undefined>
    >
  ): v.InferOutput<typeof schema> =>
    generateDate(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn
    });

  #mockPicklist = (
    schema: v.PicklistSchema<
      v.PicklistOptions,
      v.ErrorMessage<v.PicklistIssue> | undefined
    >
  ): v.InferOutput<typeof schema> =>
    generateChoice(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn,
      choices: schema.options
    });

  #mockIntersect = (
    schema: v.IntersectSchema<
      v.IntersectOptions,
      v.ErrorMessage<v.IntersectIssue> | undefined
    >
  ): v.InferOutput<typeof schema> =>
    generateIntersect(schema, {
      mockItem: (item) => this.#mock(item),
      onWarn: this.options.onWarn
    });

  #mockLiteral = (
    schema: v.LiteralSchema<
      v.Literal,
      v.ErrorMessage<v.LiteralIssue> | undefined
    >
  ): v.InferOutput<typeof schema> => schema.literal;

  #mockMap = (
    schema:
      | v.MapSchema<
          SyncSchema,
          SyncSchema,
          v.ErrorMessage<v.MapIssue> | undefined
        >
      | v.MapSchemaAsync<Schema, Schema, v.ErrorMessage<v.MapIssue> | undefined>
  ): v.InferOutput<typeof schema> =>
    generateMap(schema, {
      entriesLength: this.options.mapEntriesLength,
      mockItem: (item) => this.#mock(item),
      onWarn: this.options.onWarn
    });

  #mockNaN = (
    schema: v.NanSchema<v.ErrorMessage<v.NanIssue> | undefined>
  ): v.InferOutput<typeof schema> => NaN;

  #mockEnum = (
    schema: v.EnumSchema<v.Enum, v.ErrorMessage<v.EnumIssue> | undefined>
  ): v.InferOutput<typeof schema> =>
    generateChoice(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn,
      choices: this.#getValidEnumValues(schema.enum)
    });

  #mockRequired = <TSchema extends MaybeRequiredSchema<Schema | SyncSchema>>(
    schema: RequiredSchema<TSchema>
  ): v.InferOutput<typeof schema> => {
    if (isNestedRequired(schema.wrapped)) {
      return this.#mock(schema.wrapped.wrapped);
    }
    return this.#mock(schema.wrapped);
  };

  // Wrapper handlers (nullable / nullish / optional / undefinedable) must NOT
  // eagerly evaluate `this.#mock(schema.wrapped)` before picking a branch.
  // Array literals evaluate eagerly, so passing the wrapped mock into
  // `arrayElement([this.#mock(...), null])` recurses into the entire wrapped
  // schema tree on every call — catastrophic for self-referencing schemas
  // wrapped in nullish (where each level of recursion descends through every
  // nullish-lazy branch before the random roll discards most of them).
  //
  // The fix: roll the branch first, descend only when the wrapped branch is
  // chosen. Sampling distributions are preserved.

  #mockNullable = (
    schema:
      | v.NullableSchema<SyncSchema, SyncSchema>
      | v.NullableSchemaAsync<Schema, Schema>
  ): v.InferOutput<typeof schema> =>
    this.options.faker.datatype.boolean() ? this.#mock(schema.wrapped) : null;

  #mockNullish = (
    schema:
      | v.NullishSchema<
          SyncSchema,
          v.Default<v.GenericSchema, null | undefined>
        >
      | v.NullishSchemaAsync<
          Schema,
          v.DefaultAsync<v.GenericSchemaAsync, null | undefined>
        >
  ): v.InferOutput<typeof schema> => {
    if (schema.default !== undefined) {
      return v.getDefault(schema);
    }
    // 1/3 each of wrapped / null / undefined. Faker's `arrayElement` over a
    // 3-tuple of string tags is cheap (no schema evaluation, no allocation
    // beyond the literal) and respects the seeded PRNG.
    const branch = this.options.faker.helpers.arrayElement([
      `wrapped`,
      `null`,
      `undefined`
    ] as const);
    if (branch === `wrapped`) return this.#mock(schema.wrapped);
    return branch === `null` ? null : undefined;
  };

  #mockNull = (
    schema: v.NullSchema<v.ErrorMessage<v.NullIssue> | undefined>
  ): v.InferOutput<typeof schema> => null;

  #mockNumber = (
    schema: SchemaMaybeWithPipe<
      v.NumberSchema<v.ErrorMessage<v.NumberIssue> | undefined>
    >
  ): v.InferOutput<typeof schema> =>
    generateNumber(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn
    });

  #mockObject = (
    schema:
      | v.ObjectSchema<
          v.ObjectEntries,
          v.ErrorMessage<v.ObjectIssue> | undefined
        >
      | v.ObjectSchemaAsync<
          v.ObjectEntriesAsync,
          v.ErrorMessage<v.ObjectIssue> | undefined
        >
  ): v.InferOutput<typeof schema> =>
    generateObject(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn,
      mockItem: (s, key) => this.#mock(s, key)
    });

  #mockOptional = (
    schema:
      | v.OptionalSchema<SyncSchema, v.Default<v.GenericSchema, undefined>>
      | v.OptionalSchemaAsync<
          Schema,
          v.DefaultAsync<v.GenericSchemaAsync, undefined>
        >
  ): v.InferOutput<typeof schema> => {
    // When the schema declares a default, honor it — `parse` will fill that
    // value in when the key is absent, so emitting it here keeps parse(mock)
    // structurally equal to mock(). `schema.default` may be a value or a
    // function (per Valibot's `getDefault` helper).
    if (schema.default !== undefined) {
      return v.getDefault(schema);
    }
    // Lazy coin-flip: see the wrapper-handlers note above #mockNullable.
    return this.options.faker.datatype.boolean()
      ? this.#mock<v.GenericSchema | v.GenericSchemaAsync>(schema.wrapped)
      : undefined;
  };

  #mockRecord = <
    Key extends v.BaseSchema<
      string,
      number | string | symbol,
      v.BaseIssue<unknown>
    > = v.BaseSchema<string, number | string | symbol, v.BaseIssue<unknown>>,
    Value extends Schema = Schema
  >(
    schema: Value extends v.GenericSchema
      ? v.RecordSchema<Key, Value, v.ErrorMessage<v.RecordIssue> | undefined>
      : v.RecordSchemaAsync<
          Key,
          Value,
          v.ErrorMessage<v.RecordIssue> | undefined
        >
  ): v.InferOutput<typeof schema> =>
    // `generateRecord` returns a plain `Record`; its runtime result satisfies
    // the schema's inferred output by construction (keys and values are each
    // mocked from the schema), verified by the record round-trip tests.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
    generateRecord(schema, {
      entriesLength: this.options.recordKeysLength,
      onWarn: this.options.onWarn,
      mockItem: (item) => this.#mock(item)
    }) as v.InferOutput<typeof schema>;

  /**
   * `lazy` schema: getter returns the actual schema. We pass `undefined` since
   * we have no input value during mocking. Only the sync `LazySchema` variant
   * is fully supported here — `LazySchemaAsync.getter` may return a Promise,
   * in which case we can't mock synchronously and emit a warning.
   */
  #mockLazy = (
    schema:
      | v.LazySchema<v.GenericSchema>
      | v.LazySchemaAsync<v.GenericSchema | v.GenericSchemaAsync>
  ): v.InferOutput<typeof schema> => {
    const inner = schema.getter(undefined);
    if (inner instanceof Promise) {
      this.options.onWarn(
        `lazy: async getter returned a Promise; synchronous mock() cannot resolve it. Use parseAsync at call sites that need this schema.`
      );
      return undefined;
    }
    return this.#mock(inner);
  };

  #mockSet = <
    TSchema extends
      | v.SetSchema<SyncSchema, v.ErrorMessage<v.SetIssue> | undefined>
      | v.SetSchemaAsync<Schema, v.ErrorMessage<v.SetIssue> | undefined> =
      | v.SetSchema<SyncSchema, v.ErrorMessage<v.SetIssue> | undefined>
      | v.SetSchemaAsync<Schema, v.ErrorMessage<v.SetIssue> | undefined>
  >(
    schema: SchemaMaybeWithPipe<TSchema>
  ): v.InferOutput<TSchema> =>
    generateSet(schema, {
      faker: this.options.faker,
      onWarn: this.options.onWarn,
      mockItem: (item) => this.#mock(item)
    });

  #mockString = (
    schema: SchemaMaybeWithPipe<
      v.StringSchema<v.ErrorMessage<v.StringIssue> | undefined>
    >,
    keyName?: string
  ): v.InferOutput<typeof schema> =>
    generateString(schema, {
      faker: this.options.faker,
      keyName,
      stringMap: this.options.stringMap,
      actionHandlers: this.#stringActionHandlers,
      formatGenerators: this.#stringFormatGenerators,
      // Deliberately consuming the deprecated `mockeryMapper` for backwards
      // compatibility; `onDeprecatedMapper` below emits the one-time warning.
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      mockeryMapper: this.options.mockeryMapper,
      onDeprecatedMapper: () => {
        if (this.#mockeryMapperWarned) return;
        this.#mockeryMapperWarned = true;
        this.options.onWarn(
          `\`mockeryMapper\` is deprecated and will be removed in a future major. ` +
            `Prefer \`stringMap\` for per-key overrides, or contribute an action handler upstream.`
        );
      },
      onWarn: this.options.onWarn
    });

  #mockTuple = (
    schema:
      | v.TupleSchema<v.TupleItems, v.ErrorMessage<v.TupleIssue> | undefined>
      | v.TupleSchemaAsync<
          v.TupleItemsAsync,
          v.ErrorMessage<v.TupleIssue> | undefined
        >
  ): v.InferOutput<typeof schema> =>
    generateTuple(schema, {
      onWarn: this.options.onWarn,
      mockItem: (item) => this.#mock(item)
    });

  #mockUnion = (
    schema:
      | v.UnionSchema<
          v.UnionOptions,
          v.ErrorMessage<v.UnionIssue<v.BaseIssue<unknown>>> | undefined
        >
      | v.UnionSchemaAsync<
          v.UnionOptions | v.UnionOptionsAsync,
          v.ErrorMessage<v.UnionIssue<v.BaseIssue<unknown>>> | undefined
        >
  ): v.InferOutput<typeof schema> =>
    generateUnion(schema, {
      mockItem: (item) => this.#mock(item),
      pickOption: (opts) => this.options.faker.helpers.arrayElement(opts),
      onWarn: this.options.onWarn
    });

  #mockUndefined = (
    schema: v.UndefinedSchema<v.ErrorMessage<v.UndefinedIssue> | undefined>
  ): v.InferOutput<typeof schema> => undefined;

  #mockVariant = <Key extends string = string>(
    schema: v.VariantSchema<
      Key,
      v.VariantOptions<Key>,
      v.ErrorMessage<v.VariantIssue> | undefined
    >
  ): v.InferOutput<typeof schema> =>
    generateVariant(schema, {
      mockItem: (item) => this.#mock(item),
      pickOption: (opts) => this.options.faker.helpers.arrayElement(opts)
    });

  // ── Type-only schemas (no constraint surface beyond "is this type") ────

  #mockAny = (_schema: v.AnySchema): unknown =>
    this.options.faker.helpers.arrayElement([
      this.options.faker.lorem.word(),
      this.options.faker.number.int(),
      true,
      null
    ]);

  #mockUnknown = (_schema: v.UnknownSchema): unknown =>
    // `unknown` and `any` schemas are mocked identically (both accept any
    // value); reuse the `any` handler. The schemas are structurally unrelated
    // so the bridge needs an explicit cast, but neither handler reads the
    // schema, so the cast is inert at runtime.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
    this.#mockAny(_schema as unknown as v.AnySchema);

  #mockVoid = (
    _schema: v.VoidSchema<v.ErrorMessage<v.VoidIssue> | undefined>
  ): undefined => undefined;

  /**
   * `never` is unsatisfiable by design — no value passes parse. Throw a
   * MockError so callers can detect schemas that are definitionally
   * un-mockable rather than silently emitting `undefined`.
   */
  #mockNever = (
    _schema: v.NeverSchema<v.ErrorMessage<v.NeverIssue> | undefined>
  ): never => {
    throw new MockError(`never`);
  };

  #mockFunction = (
    schema: SchemaMaybeWithPipe<
      v.FunctionSchema<v.ErrorMessage<v.FunctionIssue> | undefined>
    >
  ): ((...args: unknown[]) => unknown) =>
    generateFunction(schema, {
      onWarn: this.options.onWarn,
      mockItem: (item) => this.#mock(item)
    });

  #mockSymbol = (
    _schema: v.SymbolSchema<v.ErrorMessage<v.SymbolIssue> | undefined>
  ): symbol => Symbol(`valimock`);

  #mockPromise = async (
    _schema: v.PromiseSchema<v.ErrorMessage<v.PromiseIssue> | undefined>
  ): Promise<unknown> =>
    // oxlint-disable-next-line unicorn/no-useless-promise-resolve-reject -- conflicts with typescript/promise-function-async (needs `async`) and typescript/require-await (rejects an async arrow returning bare `undefined`); this is the only form all three accept
    Promise.resolve(undefined);

  #mockUndefinedable = (
    schema:
      | v.UndefinedableSchema<SyncSchema, v.Default<v.GenericSchema, undefined>>
      | v.UndefinedableSchemaAsync<
          Schema,
          v.DefaultAsync<v.GenericSchemaAsync, undefined>
        >
  ): v.InferOutput<typeof schema> => {
    if (schema.default !== undefined) {
      return v.getDefault(schema);
    }
    // Lazy coin-flip: see the wrapper-handlers note above #mockNullable.
    return this.options.faker.datatype.boolean()
      ? this.#mock(schema.wrapped)
      : undefined;
  };

  /**
   * `instance` validates `input instanceof schema.class`. We can only produce a
   * fitting mock when the class has a zero-arg constructor; otherwise we warn
   * and return a best-effort `Object.create(prototype)` instance.
   */
  #mockInstance = (
    schema: v.InstanceSchema<
      v.Class,
      v.ErrorMessage<v.InstanceIssue> | undefined
    >
  ): unknown => {
    try {
      const Class = schema.class;
      return new Class();
    } catch (err) {
      this.options.onWarn(
        `instance(${schema.class.name}): class requires constructor arguments; returning a prototype-based placeholder. (${String(err)})`
      );
      return Object.create((schema.class as { prototype: object }).prototype);
    }
  };

  /**
   * `blob` schema with pipeline support. Honors size / min_size / max_size /
   * not_size / mime_type. Returns a placeholder when the `Blob` global is
   * unavailable (Node < 18 without polyfills).
   */
  #mockBlob = (
    schema: SchemaMaybeWithPipe<
      v.BlobSchema<v.ErrorMessage<v.BlobIssue> | undefined>
    >
  ): unknown => generateBlob(schema, { onWarn: this.options.onWarn });

  /**
   * `file` schema with pipeline support. Same action set as `blob` since File
   * extends Blob. Returns a placeholder when the `File` global is unavailable.
   */
  #mockFile = (
    schema: SchemaMaybeWithPipe<
      v.FileSchema<v.ErrorMessage<v.FileIssue> | undefined>
    >
  ): unknown => generateFile(schema, { onWarn: this.options.onWarn });

  #schemas: Record<string, (schema: never) => unknown> = {
    any: this.#mockAny,
    array: this.#mockArray,
    bigint: this.#mockBigint,
    blob: this.#mockBlob,
    boolean: this.#mockBoolean,
    date: this.#mockDate,
    enum: this.#mockEnum,
    exact_optional: this.#mockOptional,
    file: this.#mockFile,
    function: this.#mockFunction,
    instance: this.#mockInstance,
    intersect: this.#mockIntersect,
    lazy: this.#mockLazy,
    literal: this.#mockLiteral,
    loose_object: this.#mockObject,
    loose_tuple: this.#mockTuple,
    map: this.#mockMap,
    nan: this.#mockNaN,
    never: this.#mockNever,
    non_nullable: this.#mockRequired,
    non_nullish: this.#mockRequired,
    non_optional: this.#mockRequired,
    null: this.#mockNull,
    nullable: this.#mockNullable,
    nullish: this.#mockNullish,
    number: this.#mockNumber,
    object: this.#mockObject,
    object_with_rest: this.#mockObject,
    optional: this.#mockOptional,
    picklist: this.#mockPicklist,
    promise: this.#mockPromise,
    record: this.#mockRecord,
    set: this.#mockSet,
    strict_object: this.#mockObject,
    strict_tuple: this.#mockTuple,
    string: this.#mockString,
    symbol: this.#mockSymbol,
    tuple: this.#mockTuple,
    tuple_with_rest: this.#mockTuple,
    undefined: this.#mockUndefined,
    undefinedable: this.#mockUndefinedable,
    union: this.#mockUnion,
    unknown: this.#mockUnknown,
    variant: this.#mockVariant,
    void: this.#mockVoid
  };
}
