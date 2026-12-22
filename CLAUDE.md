# Working agreements

- If a request can be read more than one way, say which reading you took. Ask first when the wrong one would be hard to undo.
- Keep a change to what the task needs, in the style of the code around it. Report unrelated problems instead of fixing them, so the diff stays easy to review.
- When two patterns in the code conflict, follow the newer or better-tested one and say which you left behind, because a blend gives the next reader a third pattern.
- Write tests that fail when the behavior they protect breaks, and let the test name say why that behavior matters.
- Fix lint warnings as well as errors before a change merges. `warn` only means the rule shouldn't interrupt work in progress.
- Write prose in Markdown, code comments, commits and PR descriptions as one soft-wrapped line per paragraph, because hard-wrapped text reflows badly and makes noisy diffs.
- When you report back, say what you skipped, what failed and what you didn't verify. A silent gap costs more to find later.

# Releases

Releases are managed by Bumpy, so every PR needs a bump file: `yarn bumpy add --packages "valimock:minor" --message "…" --name "my-change"`, or `--empty` when nothing ships. Update it as the PR grows, because its text becomes the changelog. `.bumpy/README.md` has the details.

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.

<!--VITE PLUS END-->

<!--WALLABY START-->

# Using Wallaby for Test Feedback

Prefer Wallaby over a fresh `vp test` run for test feedback. Load the `wallaby` skill for the workflow and CLI usage.

Never call `wallaby_updateProjectSnapshots`/`--snapshots` (without a path) casually — it rewrites every snapshot. Prefer file-scoped or test-scoped variants.

<!--WALLABY END-->
