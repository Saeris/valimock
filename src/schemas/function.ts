import type * as v from "valibot";
import { walkPipe } from "../utils/walkPipe.js";
import { unhandledAction } from "../utils/warnings.js";
import type { Schema, SchemaMaybeWithPipe } from "../types.js";

/**
 * Generate a mock function for a Valibot function schema. `args` and `returns`
 * wrap the function `parse` is given and check each call, so the mock accepts
 * any arguments and returns a mock of the `returns` schema.
 */
export interface GenerateFunctionOptions {
  onWarn?: (message: string) => void;
  mockItem: (schema: Schema) => unknown;
}

export type FunctionSchemaInput = SchemaMaybeWithPipe<
  v.FunctionSchema<v.ErrorMessage<v.FunctionIssue> | undefined>
>;

interface FunctionContext {
  returns: Schema | undefined;
}

const handlers = {
  args: (): void => {},
  returns: (
    ctx: FunctionContext,
    action: v.GenericPipeItem | v.GenericPipeItemAsync
  ): void => {
    // Valibot keeps the schema of a `returns` action on `schema`.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
    if (`schema` in action) ctx.returns = action.schema as Schema;
  }
};

export const generateFunction = (
  schema: FunctionSchemaInput,
  options: GenerateFunctionOptions
): ((...args: unknown[]) => unknown) => {
  const { returns } = walkPipe<FunctionContext>(
    schema,
    { returns: undefined },
    handlers,
    (type, kind) => options.onWarn?.(unhandledAction(`function`, type, kind))
  );
  return () => (returns ? options.mockItem(returns) : undefined);
};
