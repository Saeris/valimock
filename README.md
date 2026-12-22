<div align="center">

# 🃏 Valimock

[![npm version][npm_badge]][npm]
[![CI status][ci_badge]][ci]

Generate mock data for [Valibot][valibot] schemas using [Faker][faker]

</div>

---

## 📦 Installation

```bash
npm install --save-dev valimock @faker-js/faker
```

```bash
yarn add -D valimock @faker-js/faker
```

> [!NOTE]
>
> Tested against `valibot >= 1.4.0` and `@faker-js/faker >= 10.0.0`. Older
> versions of either may still work — the peer-dependency ranges remain
> permissive — but the test matrix runs against current majors.

## 🔧 Usage

Import and optionally configure a new instance of the `Valimock` class, then pass along your `valibot` schema to `mock()`, that's it!

```ts
import {
  parse,
  array,
  union,
  string,
  pipe,
  url,
  number,
  maxValue
} from "valibot";
import { Valimock } from "valimock";

describe(`example test`, () => {
  it(`should generate valid mock data`, () => {
    const schema = array(
      union([pipe(string(), url()), pipe(number(), maxValue(20))])
    );
    const result = new Valimock().mock(schema);
    expect(parse(schema, result)).toStrictEqual(result);
  });
});
```

> [!NOTE]
>
> For async schemas, you will need to use `parseAsync()`. Be aware that async schemas generate a `Promise` and may need to be `await`'ed depending on usage.
>
> Please see the [`__tests__`][tests] folder for more usage examples of different schema types.

### Configuration

`new Valimock(options)` accepts a partial options object:

| option               | type                                                 | default                | purpose                                                                                                                                                   |
| -------------------- | ---------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `faker`              | `Faker`                                              | default Faker instance | Faker instance used for all generation; supply your own to control locale or seeding centrally                                                            |
| `seed`               | `number \| number[]`                                 | `undefined`            | Re-seeds Faker at the start of every top-level `mock()` call for deterministic output                                                                     |
| `stringMap`          | `Record<string, () => string>`                       | `undefined`            | Per-key string overrides (when generating strings inside an object). Wins over the built-in format/key-name routing.                                      |
| `stringActions`      | `Record<string, StringActionHandler>`                | `{}`                   | Handlers for string pipe actions Valimock doesn't know, keyed by action `type`. See [Extending string generation](#extending-string-generation).          |
| `stringFormats`      | `Record<string, StringFormatGenerator>`              | `{}`                   | Generators for the format names your `stringActions` handlers record in `ctx.format`.                                                                     |
| `customMocks`        | `Record<string, (schema, options, mock) => unknown>` | `{}`                   | Generators for Valibot schema `type`s Valimock doesn't yet support. Keyed by `schema.type`; `mock` recurses into nested schemas with the same instance.   |
| `recordKeysLength`   | `number`                                             | `1`                    | How many entries to generate for a `record()` schema                                                                                                      |
| `mapEntriesLength`   | `number`                                             | `1`                    | How many entries to generate for a `map()` schema                                                                                                         |
| `throwOnUnknownType` | `boolean`                                            | `false`                | When true, throw a `MockError` for unrecognized schema types instead of warning                                                                           |
| `onWarn`             | `(message: string) => void`                          | `console.warn`         | Diagnostic sink. Receives unhandled-action notices, retry-budget exhaustion, and generation errors. Set to `() => {}` to silence.                         |
| `mockeryMapper`      | `MockeryMapper`                                      | built-in defaults      | **Deprecated.** Prefer `stringMap` or contributing an action handler. Still consulted for backwards compatibility; emits a one-time warning when invoked. |

### Extending string generation

Libraries that ship their own string actions (`v.pipe(v.string(), did())`)
can teach Valimock to generate matching values without replacing the whole
string generator. A `stringActions` handler runs when its action `type` is
found in a pipe and records what it learned on the `StringContext`, usually
by naming a format; a `stringFormats` generator with that name then produces
the value. Everything else (length bounds, `stringMap`, key-name heuristics)
keeps working around them.

```ts
import { Valimock } from "valimock";

const mock = new Valimock({
  stringActions: {
    // `did()` is a validation action with `type: "did"`.
    did: (ctx) => {
      ctx.format = `did`;
    },
    // Handlers can read the action's requirement and stash it for the
    // generator in `ctx.custom`.
    accept: (ctx, action) => {
      ctx.format = `mime`;
      ctx.custom.accept = (action as { requirement: string[] }).requirement;
    }
  },
  stringFormats: {
    did: (ctx) => `did:plc:${ctx.faker.string.alphanumeric(24).toLowerCase()}`,
    mime: (ctx) => ctx.faker.helpers.arrayElement(ctx.custom.accept as string[])
  }
});
```

Both tables are merged over the built-in registries, so an entry can also
override how Valimock handles one of its own actions.

## API Coverage

Valimock's string mocking is built around a small pipeline (`src/schemas/string/`)
with a per-action registry. Adding support for a new Valibot action is a
one-line addition to the registry, or a `stringActions` entry from userland.
See [Contributing](#-contributing) below.

Any schema type Valimock doesn't yet support can be handled by supplying a
`customMocks` entry keyed by the schema's `type` field. The entry receives
the schema, the instance options, and a `mock` function that recurses into
nested schemas with the same instance, so container types can be mocked
without constructing a second `Valimock`. When Valimock has no built-in
mocker and no matching `customMocks` entry (notably for `v.custom(...)`), it
emits an `onWarn` notice and returns `undefined` rather than silently
producing an invalid value. Set `throwOnUnknownType: true` to turn that into
a thrown `MockError`.

### Schemas

|        Any         |       Array       |     Bigint      |      Blob      |      Boolean      |    Custom     |       Date        |
| :----------------: | :---------------: | :-------------: | :------------: | :---------------: | :-----------: | :---------------: |
|         ✔          |         ✔         |        ✔        |       ✔        |         ✔         |      ➖       |         ✔         |
|      **Enum**      | **ExactOptional** |    **File**     |  **Function**  |   **Instance**    | **Intersect** |     **Lazy**      |
|         ✔          |         ✔         |        ✔        |       ✔        |         ✔         |       ✔       |         ✔         |
|    **Literal**     |  **LooseObject**  | **LooseTuple**  |    **Map**     |      **NaN**      |   **Never**   |     **Null**      |
|         ✔          |         ✔         |        ✔        |       ✔        |         ✔         |       ✔       |         ✔         |
|    **Nullable**    |    **Nullish**    | **NonNullable** | **NonNullish** |  **NonOptional**  |  **Number**   |    **Object**     |
|         ✔          |         ✔         |        ✔        |       ✔        |         ✔         |       ✔       |         ✔         |
| **ObjectWithRest** |   **Optional**    |  **Picklist**   |  **Promise**   |    **Record**     |    **Set**    | **StrictObject**  |
|         ✔          |         ✔         |        ✔        |       ✔        |         ✔         |       ✔       |         ✔         |
|  **StrictTuple**   |    **String**     |   **Symbol**    |   **Tuple**    | **TupleWithRest** | **Undefined** | **Undefinedable** |
|         ✔          |         ✔         |        ✔        |       ✔        |         ✔         |       ✔       |         ✔         |
|     **Union**      |    **Unknown**    |   **Variant**   |    **Void**    |                   |               |                   |
|         ✔          |         ✔         |        ✔        |       ✔        |                   |               |                   |

**Legend**: ✔ implemented · ⚠ partial · ❌ not implemented · ➖ user-supplied via `customMocks`

`custom` schemas run an arbitrary user predicate that Valimock has no general
way to satisfy. Provide a matching `customMocks` entry keyed by the schema's
`type` (`"custom"`, or a more specific tag if you wrap multiple `custom()`
calls in a brand) to produce a value that will pass the predicate.

For environment-dependent schemas (`blob`, `file`, `function`, `promise`,
`instance`), Valimock returns a structural placeholder when the relevant
global isn't available (e.g. `Blob` / `File` outside Node ≥18 / browsers /
jsdom). The `onWarn` sink surfaces a notice in those cases.

### Actions

#### Array

| `checkItems` | `empty` | `everyItem` | `excludes` | `filterItems` | `includes` | `length` | `maxLength` | `minLength` | `nonEmpty` | `notLength` | `someItem` | `sortItems` |
| :----------: | :-----: | :---------: | :--------: | :-----------: | :--------: | :------: | :---------: | :---------: | :--------: | :---------: | :--------: | :---------: |
|      ⚠       |    ✔    |      ⚠      |     ✔      |       ⚠       |     ✔      |    ✔     |      ✔      |      ✔      |     ✔      |      ✔      |     ⚠      |      ✔      |

Items are mocked until one passes the predicates (⚠), up to 256 discarded items per array; a predicate that almost no value of the item schema passes runs out and warns. `mapItems`, `findItem` and `reduceItems` run arbitrary code or replace the array, so they are not supported.

#### Tuple

| `checkItems` | `empty` | `everyItem` | `excludes` | `includes` | `length` | `maxLength` | `minLength` | `nonEmpty` | `notLength` | `someItem` |
| :----------: | :-----: | :---------: | :--------: | :--------: | :------: | :---------: | :---------: | :--------: | :---------: | :--------: |
|      ⚠       |    ✔    |      ⚠      |     ⚠      |     ⚠      |    ✔     |      ✔      |      ✔      |     ✔      |      ✔      |     ⚠      |

The declared items fix a tuple's length; only `looseTuple` and `tupleWithRest` grow to reach a longer one. Actions on the items (⚠) are met by mocking the whole tuple again, up to 64 times.

#### Object and Record

| `entries` | `maxEntries` | `minEntries` | `notEntries` |
| :-------: | :----------: | :----------: | :----------: |
|     ✔     |      ✔       |      ✔       |      ✔       |

A record gets as many entries as the pipe allows closest to `recordKeysLength`. On an object, optional keys without a default are left out or filled in to reach the count, and `looseObject` and `objectWithRest` gain undeclared keys. `partialCheck` runs an arbitrary predicate and is not supported.

#### Map and Set

| `maxSize` | `minSize` | `notSize` | `size` |
| :-------: | :-------: | :-------: | :----: |
|     ✔     |     ✔     |     ✔     |   ✔    |

#### Blob and File

| `maxSize` | `mimeType` | `minSize` | `notSize` | `size` |
| :-------: | :--------: | :-------: | :-------: | :----: |
|     ✔     |     ✔      |     ✔     |     ✔     |   ✔    |

#### BigInt

| `gtValue` | `ltValue` | `maxValue` | `minValue` | `multipleOf` | `notValue` | `notValues` | `toBigint` | `toMaxValue` | `toMinValue` | `value` | `values` |
| :-------: | :-------: | :--------: | :--------: | :----------: | :--------: | :---------: | :--------: | :----------: | :----------: | :-----: | :------: |
|     ✔     |     ✔     |     ✔      |     ✔      |      ✔       |     ✔      |      ✔      |     ✔      |      ✔       |      ✔       |    ✔    |    ✔     |

#### Date

| `gtValue` | `ltValue` | `maxValue` | `minValue` | `notValue` | `notValues` | `toDate` | `toMaxValue` | `toMinValue` | `value` | `values` |
| :-------: | :-------: | :--------: | :--------: | :--------: | :---------: | :------: | :----------: | :----------: | :-----: | :------: |
|     ✔     |     ✔     |     ✔      |     ✔      |     ✔      |      ✔      |    ✔     |      ✔       |      ✔       |    ✔    |    ✔     |

#### Number

| `finite` | `gtValue` | `integer` | `ltValue` | `maxValue` | `minValue` | `multipleOf` | `notValue` | `notValues` | `safeInteger` | `toMaxValue` | `toMinValue` | `toNumber` | `value` | `values` |
| :------: | :-------: | :-------: | :-------: | :--------: | :--------: | :----------: | :--------: | :---------: | :-----------: | :----------: | :----------: | :--------: | :-----: | :------: |
|    ✔     |     ✔     |     ✔     |     ✔     |     ✔      |     ✔      |      ✔       |     ✔      |      ✔      |       ✔       |      ✔       |      ✔       |     ✔      |    ✔    |    ✔     |

#### Boolean, Enum and Picklist

| `check` | `gtValue` | `guard` | `ltValue` | `maxValue` | `minValue` | `notValue` | `notValues` | `toBoolean` | `toMaxValue` | `toMinValue` | `toNumber` | `toString` | `value` | `values` |
| :-----: | :-------: | :-----: | :-------: | :--------: | :--------: | :--------: | :---------: | :---------: | :----------: | :----------: | :--------: | :--------: | :-----: | :------: |
|    ✔    |     ✔     |    ✔    |     ✔     |     ✔      |     ✔      |     ✔      |      ✔      |      ✔      |      ✔       |      ✔       |     ✔      |     ✔      |    ✔    |    ✔     |

These schemas have few possible values, so each action filters the list with Valibot's own code, `check` and `guard` predicates included.

#### Function

| `args` | `returns` |
| :----: | :-------: |
|   ✔    |     ✔     |

The mock function ignores its arguments and returns a mock of the `returns` schema.

#### String

| `base64` | `bic` | `bytes` | `codePoints` | `creditCard` | `cuid2` | `decimal` | `digits` | `domain` | `email` | `emoji` | `empty` | `endsWith` |
| :------: | :---: | :-----: | :----------: | :----------: | :-----: | :-------: | :------: | :------: | :-----: | :-----: | :-----: | :--------: |
|    ✔     |   ✔   |    ✔    |      ✔       |      ✔       |    ✔    |     ✔     |    ✔     |    ✔     |    ✔    |    ✔    |    ✔    |     ✔      |

| `excludes` | `graphemes` | `gtValue` | `hash` | `hexColor` | `hexadecimal` | `imei` | `includes` | `ip` | `ipv4` | `ipv6` | `isbn` | `isoDate` |
| :--------: | :---------: | :-------: | :----: | :--------: | :-----------: | :----: | :--------: | :--: | :----: | :----: | :----: | :-------: |
|     ✔      |      ✔      |     ✔     |   ✔    |     ✔      |       ✔       |   ✔    |     ✔      |  ✔   |   ✔    |   ✔    |   ✔    |     ✔     |

| `isoDateTime` | `isoDateTimeSecond` | `isoTime` | `isoTimeSecond` | `isoTimestamp` | `isoWeek` | `isrc` | `jwsCompact` | `ksuid` | `length` | `ltValue` | `mac` | `mac48` |
| :-----------: | :-----------------: | :-------: | :-------------: | :------------: | :-------: | :----: | :----------: | :-----: | :------: | :-------: | :---: | :-----: |
|       ✔       |          ✔          |     ✔     |        ✔        |       ✔        |     ✔     |   ✔    |      ✔       |    ✔    |    ✔     |     ✔     |   ✔   |    ✔    |

| `mac64` | `maxBytes` | `maxCodePoints` | `maxGraphemes` | `maxLength` | `maxValue` | `maxWords` | `minBytes` | `minCodePoints` | `minGraphemes` | `minLength` | `minValue` | `minWords` |
| :-----: | :--------: | :-------------: | :------------: | :---------: | :--------: | :--------: | :--------: | :-------------: | :------------: | :---------: | :--------: | :--------: |
|    ✔    |     ✔      |        ✔        |       ✔        |      ✔      |     ✔      |     ✔      |     ✔      |        ✔        |       ✔        |      ✔      |     ✔      |     ✔      |

| `nanoid` | `nonEmpty` | `nonTrimmed` | `notBytes` | `notCodePoints` | `notGraphemes` | `notLength` | `notValue` | `notValues` | `notWords` | `octal` | `regex` | `rfcEmail` |
| :------: | :--------: | :----------: | :--------: | :-------------: | :------------: | :---------: | :--------: | :---------: | :--------: | :-----: | :-----: | :--------: |
|    ✔     |     ✔      |      ✔       |     ✔      |        ✔        |       ✔        |      ✔      |     ✔      |      ✔      |     ✔      |    ✔    |    ✔    |     ✔      |

| `slug` | `startsWith` | `trimmed` | `ulid` | `url` | `uuid` | `value` | `values` | `words` |
| :----: | :----------: | :-------: | :----: | :---: | :----: | :-----: | :------: | :-----: |
|   ✔    |      ✔       |     ✔     |   ✔    |   ✔   |   ✔    |    ✔    |    ✔     |    ✔    |

Sizes are counted the way Valibot counts them: UTF-16 code units for the `length` family, UTF-8 bytes, code points, grapheme clusters, and words segmented with the action's locales. Generators aim at the ASCII reading of these bounds, where all four units agree; a non-ASCII value (an emoji, or accented text from a regex or `examples`) is measured in each unit and truncated a whole grapheme cluster at a time, so a surrogate pair is never split. `minValue`, `maxValue`, `gtValue` and `ltValue` compare strings lexicographically, as Valibot does when the requirement is a string.

#### String transformations

| `normalize` | `toCamelCase` | `toKebabCase` | `toLowerCase` | `toMaxValue` | `toMinValue` | `toPascalCase` | `toSnakeCase` | `toString` | `toUpperCase` | `trim` | `trimEnd` | `trimStart` |
| :---------: | :-----------: | :-----------: | :-----------: | :----------: | :----------: | :------------: | :-----------: | :--------: | :-----------: | :----: | :-------: | :---------: |
|      ✔      |       ✔       |       ✔       |       ✔       |      ✔       |      ✔       |       ✔        |       ✔       |     ✔      |       ✔       |   ✔    |     ✔     |      ✔      |

Valimock returns the pipe's output, and `parse` has to hand that value back unchanged, so a mock for a transforming pipe is a value each transformation leaves as it is: lowercase for `toLowerCase`, already snake_case for `toSnakeCase`, at least the requirement for `toMinValue`. Valimock applies the transformation with Valibot's own code to get there. A format value is transformed only when the format action still accepts the result (an email lowercases cleanly; a BIC does not), otherwise generation retries.

Not supported (string), because no general strategy exists:

- `check`, `rawCheck` and `guard` run an arbitrary predicate. Give such a field a `stringMap` or `customMocks` entry.
- `transform` and `rawTransform` run arbitrary code, `toNumber`, `toBigint`, `toBoolean`, `toDate`, `parseJson` and `parseBoolean` change the output type, and `stringifyJson` always adds quotes, so no string comes back from `parse` unchanged.

(`notEntries` is an object action and does not apply to strings.)

#### Not supported on any schema

- `check`, `rawCheck`, `partialCheck` and `guard` run an arbitrary predicate over the whole value, so there is no general way to satisfy them. The exceptions are `boolean`, `enum` and `picklist`, whose few values can all be tried, and a sync `union`, whose mock is parsed with the whole pipe and retried.
- `transform`, `rawTransform`, `mapItems`, `reduceItems` and `findItem` run arbitrary code, and `parseJson`, `parseBoolean`, `stringifyJson` and the `toX` conversions to another type change the value. The mock is the pipe's output, and `parse` would transform it a second time.
- Async predicates (`checkAsync`, `checkItemsAsync`, ...) and `awaitAsync`, because `mock()` is synchronous.
- Schema types without a table above (`any`, `unknown`, `literal`, `lazy`, `intersect`, `variant`, `instance`, the nullable and optional wrappers, ...) ignore the actions piped onto the schema itself. Pipe onto the wrapped schema or the option instead where you can.

When Valimock encounters a validation or transformation it doesn't know how to handle in a pipe, of any schema type, it emits an `onWarn` notice (`Unhandled string transformation: transform`) and ignores the action: the generated value satisfies the rest of the constraints but may not match the unhandled one. `brand`, `flavor`, `readonly` and metadata actions never change a value, so they are silent. Override `options.onWarn` to route those notices into your test reporter, or throw from it for strict mode; `throwOnUnknownType` covers schema types only.

## 🤝 Contributing

The project uses [Vite+][viteplus] as a unified toolchain (Oxlint + Oxfmt

- tsdown + Vitest) and [Bumpy][bumpy] for versioning and release.

```bash
vp install           # install dependencies
vp check --fix       # format + lint + typecheck (with autofixes)
vp test              # run Vitest
yarn bumpy add       # create a bump file for your PR
```

Adding support for a new Valibot string action is typically a two-line
change: register a handler in [`src/schemas/string/actionHandlers.ts`](src/schemas/string/actionHandlers.ts)
and (if the action is a format selector) add the matching generator to
[`src/schemas/string/formatGenerators.ts`](src/schemas/string/formatGenerators.ts).
The property-based block in [`src/__tests__/mockString.spec.ts`](src/__tests__/mockString.spec.ts)
will exercise the new combination automatically once the action appears
in its `formats` table.

## 📣 Acknowledgements

Valimock's implementation is based on [`@anatine/zod-mock`][zod-mock]

## 🥂 License

Released under the [MIT license][license] © [Drake Costa][personal-website].

[npm_badge]: https://img.shields.io/npm/v/valimock.svg?style=flat
[npm]: https://www.npmjs.com/package/valimock
[ci_badge]: https://github.com/Saeris/valimock/actions/workflows/ci.yml/badge.svg
[ci]: https://github.com/Saeris/valimock/actions/workflows/ci.yml
[valibot]: https://github.com/fabian-hiller/valibot
[faker]: https://github.com/faker-js/faker
[viteplus]: https://viteplus.dev/
[bumpy]: https://bumpy.varlock.dev/
[tests]: ./src/__tests__/
[zod-mock]: https://github.com/anatine/zod-plugins/tree/main/packages/zod-mock
[license]: ./LICENSE.md
[personal-website]: https://saeris.gg
