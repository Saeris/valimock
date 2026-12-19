---
"valimock": minor
---

Generate mocks for the string actions added in Valibot 1.5 and 1.6: `codePoints`, `minCodePoints`, `maxCodePoints`, `notCodePoints`, `ksuid`, `trimmed` and `nonTrimmed`. Before, Valimock skipped these with an "Unhandled string validation" warning and returned values that failed the schema, such as a lorem word for a `ksuid()` field or a string with no edge whitespace for `nonTrimmed()`.
