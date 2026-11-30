---
"valimock": patch
---

Fix `seed: 0` being ignored. `mock()` only re-seeded Faker when the seed was truthy, so an instance created with a seed of 0 was left unseeded and its output changed on every run.
