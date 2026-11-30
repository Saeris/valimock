---
"valimock": patch
---

Internal lint cleanup after upgrading to `@saeris/configs` 1.7, Vite+ 1.8 and Yarn 4.19. No change to the public API. The one visible difference: mocks for `v.symbol()` now carry the description `"valimock"` instead of none.
