# valimock













## 1.9.0
<sub>2026-12-22</sub>

- [#90](https://github.com/Saeris/valimock/pull/90)  *(minor)* Thanks [@Saeris](https://github.com/Saeris)!
  Support `includes` on arrays. The required elements are placed at random positions within the pipe's length bounds, and the item schema mocks the rest. An array pipe that contradicts itself (`empty` with `includes`, a minimum length above the maximum) now warns with the actions its mock fails.

  Warn for a transformation Valimock does not handle (`transform`, `toNumber` on a string, `guard`, ...) the way it already did for a validation, and warn for both on every schema type; pipes on objects, records, maps, tuples, booleans, unions and the remaining types were never read, so their actions were skipped in silence. `brand`, `flavor`, `readonly` and metadata stay silent. If a schema you mock now warns, its mock was already not guaranteed to survive `parse`.

  Functions with `returns` now return a mock of its schema instead of `undefined`.

  Honor the rest of the actions Valibot 1.6 defines for non-string schemas, wherever a mock can satisfy them in general:

  - Arrays: `notLength`, `excludes`, `everyItem`, `someItem`, `checkItems`, `filterItems` and `sortItems`. Tuples: the same constraints except the transformations, plus the length actions.
  - Maps: `size`, `minSize`, `maxSize`, `notSize`. Records and objects: `entries`, `minEntries`, `maxEntries`, `notEntries`.
  - Bigints: `multipleOf`, `notValue`, `notValues`. Dates: `gtValue`, `ltValue`, `values`, `notValue`, `notValues`.
  - Booleans, enums and picklists: the value actions, `check` and `guard`.
  - `toMinValue` and `toMaxValue` on numbers, bigints and dates.

  Fix `gtValue` and `ltValue` on numbers from 2 up in magnitude, which could return the excluded value itself; `maxValue` with a negative bigint, which threw; and repeated `minValue` / `maxValue` on dates, where the last one won instead of the tightest.

## 1.8.0
<sub>2026-12-19</sub>

- [#88](https://github.com/Saeris/valimock/pull/88)  *(minor)* Thanks [@Saeris](https://github.com/Saeris)!
  Generate mocks for the string actions added in Valibot 1.5 and 1.6: `codePoints`, `minCodePoints`, `maxCodePoints`, `notCodePoints`, `ksuid`, `trimmed` and `nonTrimmed`. Before, Valimock skipped these with an "Unhandled string validation" warning and returned values that failed the schema, such as a lorem word for a `ksuid()` field or a string with no edge whitespace for `nonTrimmed()`.

  Count string sizes the way Valibot does. `bytes`, `codePoints`, `graphemes` and their min/max/not variants were all measured as `.length`, which rejected valid non-ASCII values (an emoji is two code units but one grapheme) and could split surrogate pairs when truncating. They are now measured in their own units, word counts use the action's locales, and non-ASCII values are truncated a grapheme cluster at a time.

  Support the string transformations `trim`, `trimStart`, `trimEnd`, `toLowerCase`, `toUpperCase`, `normalize`, `toCamelCase`, `toKebabCase`, `toPascalCase`, `toSnakeCase`, `toMinValue` and `toMaxValue`: the mock is a value the transformation leaves unchanged, so `parse` returns it as it is. Support `minValue`, `maxValue`, `gtValue` and `ltValue` with string requirements.

  Fix several string cases that returned invalid values silently: `nonTrimmed` with a `startsWith` prefix or tight length bounds, `minWords` without a maximum (threw), `notWords` on its own (never checked) and `examples` (never read). A pinned `value`, or a `values` list with no entry the rest of the pipe accepts, now warns instead of returning a value the schema rejects.

## 1.7.3
<sub>2026-11-30</sub>

- [#86](https://github.com/Saeris/valimock/pull/86)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)!
  Internal lint cleanup after upgrading to `@saeris/configs` 1.7, Vite+ 1.8 and Yarn 4.19. No change to the public API. The one visible difference: mocks for `v.symbol()` now carry the description `"valimock"` instead of none.

## 1.7.2
<sub>2026-11-30</sub>

- [#84](https://github.com/Saeris/valimock/pull/84)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)!
  Fix `seed: 0` being ignored. `mock()` only re-seeded Faker when the seed was truthy, so an instance created with a seed of 0 was left unseeded and its output changed on every run.

## 1.7.1
<sub>2026-11-04</sub>

- [#82](https://github.com/Saeris/valimock/pull/82)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)!
  Fix string generation skipping the length bound when a key-name generator (such as `faker.lorem.text()` for a `text` key) produced a value longer than the schema's `maxLength`/`maxGraphemes`/`maxBytes` allowed.

## 1.7.0
<sub>2026-11-04</sub>

- [#80](https://github.com/Saeris/valimock/pull/80)  *(minor)* Thanks [@Saeris](https://github.com/Saeris)!
  Add `stringActions` and `stringFormats` options so libraries can register generators for their own string actions without replacing the built-in string generator. Pass a `mock` function as the third argument of `customMocks` entries so container overrides can recurse with the same instance. Flatten nested pipes when collecting constraints, so `v.pipe(v.pipe(...), ...)` no longer drops inner actions such as `integer`. Seed Faker once per top-level `mock()` call instead of before every nested value, so sibling fields with the same schema no longer receive identical values.

## 1.6.0
<sub>2026-06-03</sub>

- [#77](https://github.com/Saeris/valimock/pull/77)  *(minor)* Thanks [@Saeris](https://github.com/Saeris)! - Add opt-in instrumentation hook (`new Valimock({ instrument: true })`) and a perf-regression spec asserting call-count and depth ceilings on realistic-shape schemas. Catches catastrophic regressions like the v1.5.0 wrapper-recursion bug — proven locally to detect the bug at ~2,100x explosion in call counts.
- [#79](https://github.com/Saeris/valimock/pull/79)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)! - Add Vitest `bench()` files for iteration-time performance evaluation, reusing the fixture library from the regression canary. Includes a `scripts/profile.mjs` convenience wrapper for CPU profiling. Pure tooling — no public-API or runtime changes.

## 1.5.4
<sub>2026-06-03</sub>

- [#74](https://github.com/Saeris/valimock/pull/74)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)! - Dispatch and lookup optimizations: Map-based schema dispatch in the hot #mock path, precomputed lowercase keyNameGenerators lookup, WeakMap memoization of #getValidEnumValues, and a fast path through generateString for unconstrained strings. ~1.2-1.7x faster on string- and enum-heavy schemas.
- [#75](https://github.com/Saeris/valimock/pull/75)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)! - Cache findFakerForKeyName auto-discovery results in a module-level WeakMap keyed by Faker instance. Both positive and negative results are cached, so repeat lookups of the same keyName (cached hit) and repeat lookups of unknown keyNames (cached miss) both skip the full Object.keys(faker) walk. ~1.8-2.1x faster on string-heavy schemas.

## 1.5.3
<sub>2026-06-03</sub>

- [#72](https://github.com/Saeris/valimock/pull/72)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)! - Lazify wrapper handlers (nullable / nullish / optional / undefinedable) so they descend into the wrapped schema only when the random roll picks the wrapped branch. Eliminates a ~4,700x slowdown on self-referencing schemas wrapped in nullish-lazy (the canonical `referencedMessage: v.nullish(v.lazy(() => self))` pattern).

## 1.5.2
<sub>2026-06-01</sub>

- [#69](https://github.com/Saeris/valimock/pull/69)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)! - Clean up package.json for ESM-only standards compliance: drop redundant `main`/`module`/`types` top-level fields and the non-standard `module` condition inside `exports`. The `exports.import` branch (with `types` listed first per Node's resolver requirement) is the canonical entrypoint for Node >=22 and modern bundlers, which is what this package already requires via `engines.node`. Normalizes `engines.node` from `">=22.x"` to the canonical semver `">=22"`; no behavior change (the two ranges are semver-equivalent), but the new form is idiomatic and what `node-semver` outputs after parsing.
- [#70](https://github.com/Saeris/valimock/pull/70)  *(patch)* Thanks [@Saeris](https://github.com/Saeris)! - Fix intersect dropping variant discriminator when shared keys diverge, and let `customMocks` override built-in schema handlers (notably `customMocks.any: () => undefined` to restore pre-1.5 v.any behavior).

## 1.5.1
<sub>2026-05-31</sub>

-  *(patch)* - Fix broken export references in package.json

## 1.5.0
<sub>2026-05-27</sub>

- [#66](https://github.com/Saeris/valimock/pull/66) Thanks [@Saeris](https://github.com/Saeris)! - Valibot 1.4 compatibility: warn on unhandled `custom` schemas instead of silent undefined, expand tested API surface (instance, custom, seed, throwOnUnknownType, lazyAsync), and finish the structural cleanup pass started in 1.4.0.

## 1.4.0

### Minor Changes

- [`eb2553c`](https://github.com/Saeris/valimock/commit/eb2553c603cf8c09bf84d112988a2a7d6821592b) Thanks [@Saeris](https://github.com/Saeris)! - Add basic support for `required()` and `omit()`

## 1.3.1

### Patch Changes

- [`50dfba1`](https://github.com/Saeris/valimock/commit/50dfba1d09270aeb7e1060096d687a184fdfb5a6) Thanks [@Saeris](https://github.com/Saeris)! - Enhance test resiliancy for `string()` schemas, Retry by default for possible falsy values

## 1.3.0

### Minor Changes

- [`4170123`](https://github.com/Saeris/valimock/commit/41701235c63bbd3b4c341efceb1f4e8edecab9f4) Thanks [@Saeris](https://github.com/Saeris)! - Add `variant` and `exactOptional` schema support, Improve test reliability

## 1.2.0

### Minor Changes

- [`2f875f1`](https://github.com/Saeris/valimock/commit/2f875f12e96fd4694063bf16cbd97ae6d0d58809) Thanks [@Saeris](https://github.com/Saeris)! - Add support for new String validations and Keyword matchers

  New Validations:
  - base64
  - bic
  - creditCard
  - decimal
  - empty
  - hexadecimal
  - hexColor
  - mac
  - nanoid (unstable)
  - octal

  New keywords:
  - username
  - displayName
  - firstName
  - middleName
  - lastName
  - fullName
  - gender
  - sex
  - zodiacSign
  - isbn
  - iban
  - vin
  - vrm

  Also adds support for `empty()` for both Strings and Arrays

## 1.1.1

### Patch Changes

- [`97a9221`](https://github.com/Saeris/valimock/commit/97a9221bc8efd8a3306d830c130e7f19d08171c7) Thanks [@Saeris](https://github.com/Saeris)! - Fix incorrect string max length behavior, Update dependencies

  Strings were accidentally being capped to a fixed max length when a `maxLength()` validation was not provided by the schema, resulting in unwanted behavior such as the shortening of usernames, emails, etc, which would cause validations such as `email()` to fail against the resulting mock data.

## 1.1.0

### Minor Changes

- [#42](https://github.com/Saeris/valimock/pull/42) [`7078d1f`](https://github.com/Saeris/valimock/commit/7078d1f752c11578bbf5dbe13a81aa1551eb5cfb) Thanks [@Saeris](https://github.com/Saeris)! - Support Valibot v1.1.0

## 0.1.3

### Patch Changes

- [`60b9bed`](https://github.com/Saeris/valimock/commit/60b9bedc477dd2356a4f1439e3aa97fa042c94d3) Thanks [@Saeris](https://github.com/Saeris)! - Update Valibot min version, Fix tests for intersect schema

## 0.1.2

### Patch Changes

- [`1b4a3ce`](https://github.com/Saeris/valimock/commit/1b4a3ce8ecc796d5a2a4fd1a6d8b212efbdde4f0) Thanks [@Saeris](https://github.com/Saeris)! - Upgrade Dependencies

## 0.1.1

### Patch Changes

- [#9](https://github.com/Saeris/valimock/pull/9) [`ff60f6c`](https://github.com/Saeris/valimock/commit/ff60f6ca8a3185db426e928464bff8cb8c74e94e) Thanks [@Saeris](https://github.com/Saeris)! - Fix broken `#getValidEnumValues()` method

## 0.1.0

### Minor Changes

- [#6](https://github.com/Saeris/valimock/pull/6) [`254049e`](https://github.com/Saeris/valimock/commit/254049e0cc85045a74388bbce60353e06ca2dc0c) Thanks [@Saeris](https://github.com/Saeris)! - Add support for Valibot v0.21.0
