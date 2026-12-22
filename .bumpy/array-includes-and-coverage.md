---
"valimock": minor
---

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
