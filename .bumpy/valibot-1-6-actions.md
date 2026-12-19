---
"valimock": minor
---

Generate mocks for the string actions added in Valibot 1.5 and 1.6: `codePoints`, `minCodePoints`, `maxCodePoints`, `notCodePoints`, `ksuid`, `trimmed` and `nonTrimmed`. Before, Valimock skipped these with an "Unhandled string validation" warning and returned values that failed the schema, such as a lorem word for a `ksuid()` field or a string with no edge whitespace for `nonTrimmed()`.

Count string sizes the way Valibot does. `bytes`, `codePoints`, `graphemes` and their min/max/not variants were all measured as `.length`, which rejected valid non-ASCII values (an emoji is two code units but one grapheme) and could split surrogate pairs when truncating. They are now measured in their own units, word counts use the action's locales, and non-ASCII values are truncated a grapheme cluster at a time.

Support the string transformations `trim`, `trimStart`, `trimEnd`, `toLowerCase`, `toUpperCase`, `normalize`, `toCamelCase`, `toKebabCase`, `toPascalCase`, `toSnakeCase`, `toMinValue` and `toMaxValue`: the mock is a value the transformation leaves unchanged, so `parse` returns it as it is. Support `minValue`, `maxValue`, `gtValue` and `ltValue` with string requirements.

Fix several string cases that returned invalid values silently: `nonTrimmed` with a `startsWith` prefix or tight length bounds, `minWords` without a maximum (threw), `notWords` on its own (never checked) and `examples` (never read). A pinned `value`, or a `values` list with no entry the rest of the pipe accepts, now warns instead of returning a value the schema rejects.
