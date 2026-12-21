import type { Faker } from "@faker-js/faker";
import * as v from "valibot";
import { countHandlers, makeCount, pickCount } from "../utils/countHandlers.js";
import { checksFor, failedActions } from "../utils/failedActions.js";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction, unsatisfiedActions } from "../utils/warnings.js";
import type { Schema, SchemaMaybeWithPipe } from "../types.js";

/**
 * Generate a mock object for a Valibot object schema. The shape comes from
 * `schema.entries` — each key gets a recursive `mockItem(value, key)` call
 * (the second arg supplies a property-name hint that string mocking uses to
 * route through `keyNameGenerators`).
 *
 * exactOptional quirk: if a property is declared with `exactOptional()` and
 * the mock value resolves to `undefined`, the key is omitted entirely from
 * the result rather than included with a `undefined` value. This mirrors how
 * `parse()` treats exact-optional keys when the input doesn't contain them.
 *
 * The `entries` actions count keys, so optional keys are left out or filled in to
 * reach the count they ask for. `looseObject` and `objectWithRest` also gain
 * undeclared keys.
 */
export interface GenerateObjectOptions {
  faker: Faker;
  onWarn?: (message: string) => void;
  /** Recursive element mocker — typically a bound reference to Valimock's `#mock`. */
  mockItem: (
    schema: v.GenericSchema | v.GenericSchemaAsync,
    keyName?: string
  ) => unknown;
}

export type ObjectSchemaInput =
  | SchemaMaybeWithPipe<
      | v.ObjectSchema<
          v.ObjectEntries,
          v.ErrorMessage<v.ObjectIssue> | undefined
        >
      | v.ObjectSchemaAsync<
          v.ObjectEntriesAsync,
          v.ErrorMessage<v.ObjectIssue> | undefined
        >
    >
  | SchemaMaybeWithPipe<
      v.LooseObjectSchema<
        v.ObjectEntries,
        v.ErrorMessage<v.LooseObjectIssue> | undefined
      >
    >
  | SchemaMaybeWithPipe<
      v.ObjectWithRestSchema<
        v.ObjectEntries,
        v.GenericSchema,
        v.ErrorMessage<v.ObjectWithRestIssue> | undefined
      >
    >;

const handlers = countHandlers(`entries`);
const checks = checksFor(handlers);

/** Whether `parse` accepts an object without this key and does not put the key back from a default or fallback. */
const canOmit = (schema: Schema): boolean =>
  [`exact_optional`, `nullish`, `optional`].includes(schema.type) &&
  !(`default` in schema && schema.default !== undefined) &&
  !(`fallback` in schema && schema.fallback !== undefined);

/** Drop or add entries to reach the count the pipe asks for. */
const fitEntries = (
  entries: Array<[string, unknown]>,
  schema: ObjectSchemaInput,
  options: GenerateObjectOptions
): Array<[string, unknown]> => {
  const { faker, mockItem } = options;
  const ctx = walkPipe(schema, makeCount(), handlers, (type, kind) =>
    options.onWarn?.(unhandledAction(schema.type, type, kind))
  );
  const present = new Set(entries.map(([key]) => key));
  const optional = [...present].filter((key) => canOmit(schema.entries[key]));
  const omitted = Object.keys(schema.entries).filter(
    (key) => !present.has(key)
  );
  const rest = schema.type === `object_with_rest` ? schema.rest : undefined;
  const isOpen = rest !== undefined || schema.type === `loose_object`;

  const { bounds } = ctx;
  bounds.min = Math.max(bounds.min, present.size - optional.length);
  if (!isOpen) {
    bounds.max = Math.min(bounds.max, present.size + omitted.length);
  }
  const target = pickCount(ctx, present.size);

  if (target < present.size) {
    const dropped = new Set(
      faker.helpers.arrayElements(optional, present.size - target)
    );
    return entries.filter(([key]) => !dropped.has(key));
  }
  const result = [...entries];
  for (const key of omitted.slice(0, target - present.size)) {
    // Only an exact-optional key is ever omitted; its wrapped schema mocks the value it holds when present.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
    const { wrapped } = schema.entries[key] as { wrapped?: Schema };
    if (wrapped) result.push([key, mockItem(wrapped, key)]);
  }
  const growTo = isOpen ? target : 0;
  for (let i = result.length; i < growTo; i++) {
    // The index keeps the generated keys apart.
    const key = `${faker.string.alpha(8)}${i}`;
    result.push([key, rest ? mockItem(rest) : faker.lorem.word()]);
  }
  return result;
};

export const generateObject = (
  schema: ObjectSchemaInput,
  options: GenerateObjectOptions
): Record<string, unknown> => {
  // Collected as pairs and defined in one step. Assigning `result[key]` one
  // property at a time is a keyed store, and V8 moves an object built that way
  // into dictionary mode past 12 out-of-object fields, so every mock of a wide
  // schema (about 17 keys and up) came out slow with a freshly minted map.
  // `Object.fromEntries` defines the properties, which stays fast to 128.
  const entries: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(schema.entries)) {
    const mocked = options.mockItem(value, key);
    // Skip exact_optional keys whose mock value is undefined — the absence
    // of the key is the canonical "this optional wasn't provided" form.
    if (v.isOfType(`exact_optional`, value) && typeof mocked === `undefined`) {
      continue;
    }
    entries.push([key, mocked]);
  }
  if (!(`pipe` in schema)) return Object.fromEntries(entries);

  const result = Object.fromEntries(fitEntries(entries, schema, options));
  const failed = failedActions(schema, result, checks);
  if (failed.length > 0) {
    options.onWarn?.(unsatisfiedActions(schema.type, failed));
  }
  return result;
};
