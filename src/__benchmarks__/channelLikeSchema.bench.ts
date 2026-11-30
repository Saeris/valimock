import { test, describe } from "vite-plus/test";
import { Valimock } from "../Valimock.js";
import { channelLikeSchema } from "./fixtures/index.js";

/**
 * Benchmark: `intersect([common, variant(...)])` discriminated unions.
 *
 * Exercises the intersect deepMerge path (the v1.5.1 variant-discriminator
 * regression) and variant resolution. No recursion — useful as a control
 * for the difference between shape-driven and recursion-driven cost.
 */
describe(`mock(channelLikeSchema)`, () => {
  const m = new Valimock({ onWarn: () => {} });

  {
    const _benchName = `default options`;
    test(_benchName, async ({ bench }) => {
      await bench(_benchName, () => {
        m.mock(channelLikeSchema);
      }).run();
    });
  }
});
