/** Standardised "unhandled validation" warning used by every generator. */
export const unhandledValidation = (
  schemaType: string,
  actionType: string
): string => `Unhandled ${schemaType} validation: ${actionType}`;

/** Warning for a pipe whose handled actions contradict each other, so no mock can pass them all. */
export const unsatisfiedActions = (
  schemaType: string,
  actionTypes: readonly string[]
): string =>
  `Could not satisfy every ${schemaType} constraint; the mock fails: ${actionTypes.join(`, `)}`;
