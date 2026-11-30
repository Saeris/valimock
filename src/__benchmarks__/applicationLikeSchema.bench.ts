import { test, describe } from "vite-plus/test";
import { Valimock } from "../Valimock.js";
import { applicationLikeSchema } from "./fixtures/index.js";

/**
 * Benchmark: wide-flat object, no recursion.
 *
 * Dominated by string-pipeline cost (keyNameGenerators, format generators,
 * the findFakerForKeyName cache, etc.). Useful as the canonical
 * "no-recursion" comparison case — if THIS bench regresses, the cause
 * is in the string pipeline or the dispatch loop, not a wrapper handler.
 */
describe(`mock(applicationLikeSchema)`, () => {
  const m = new Valimock({ onWarn: () => {} });

  {
    const _benchName = `default options`;
    test(_benchName, async ({ bench }) => {
      await bench(_benchName, () => {
        m.mock(applicationLikeSchema);
      }).run();
    });
  }
});
