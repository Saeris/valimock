import { defineConfig } from "vite-plus";
import { lint, fmt } from "@saeris/configs";

export default defineConfig({
  // ── Linting (Oxlint) ────────────────────────────────────────────────
  lint,
  // ── Formatting (Oxfmt) ──────────────────────────────────────────────
  fmt,
  // ── Builds (tsdown) ─────────────────────────────────────────────────
  pack: {
    deps: {
      // tsdown <0.23 compatibility: resolve external dependency subpaths.
      // Remove to preserve subpath imports as written (the new default).
      // https://tsdown.dev/options/dependencies#deps-resolvedepsubpath
      resolveDepSubpath: true
    },
    entry: [`./src/Valimock.ts`],
    clean: true,
    format: [`esm`],
    dts: true,
    outDir: `./dist`
  },
  // ── Testing (Vitest) ────────────────────────────────────────────────
  test: {
    // Vitest v4 compatibility: preserve mock call history.
    // Remove after tests no longer rely on calls from setup or earlier tests.
    // https://viteplus.dev/guide/vitest-v5#remove-unneeded-compatibility-settings
    // https://vitest.dev/guide/migration/#clearmocks-is-enabled-by-default
    clearMocks: false,
    name: `valimock`,
    globals: true,
    include: ["**/*.{test,spec}.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    environment: "node",
    passWithNoTests: true,
    // Benchmark suite (run via `vp test bench`). Files live under
    // src/__benchmarks__/ and reuse the fixture library there. Kept out of
    // the default `vp test` run so the iteration-time bench suite doesn't
    // gate CI — it answers "is this change actually faster?" not "did
    // anything break".
    benchmark: {
      include: ["src/__benchmarks__/**/*.bench.{ts,tsx}"],
      exclude: ["**/node_modules/**", "**/dist/**"]
    }
  }
});
