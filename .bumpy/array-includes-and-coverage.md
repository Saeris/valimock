---
"valimock": minor
---

Support `includes` on arrays. The required elements are placed at random positions within the pipe's length bounds, and the item schema mocks the rest. An array pipe that contradicts itself (`empty` with `includes`, a minimum length above the maximum) now warns with the actions its mock fails.
