---
"valimock": minor
---

Support `includes` on arrays. The required elements are placed at random positions within the pipe's length bounds, and the item schema mocks the rest. An array pipe that contradicts itself (`empty` with `includes`, a minimum length above the maximum) now warns with the actions its mock fails.

Warn for a transformation Valimock does not handle (`transform`, `toNumber` on a string, `guard`, ...) the way it already did for a validation, and warn for both on every schema type; pipes on objects, records, maps, tuples, booleans, unions and the remaining types were never read, so their actions were skipped in silence. `brand`, `flavor`, `readonly` and metadata stay silent. If a schema you mock now warns, its mock was already not guaranteed to survive `parse`.

Functions with `returns` now return a mock of its schema instead of `undefined`.
