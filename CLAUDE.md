# @oriel/vue3 (renderer)

Reference Vue 3 renderer for the Oriel wire protocol. Two layers: CLI-vendored shadcn-vue sources under `src/components/ui/**`, and thin `src/components/Oriel*.vue` adapters that map wire props, children, and slots onto them. The registry maps a node `type` to an adapter.

## Read first
- The ADRs in the sibling repo `../oriel/docs/adr/**` (0003 sourcing and styling, and 0002 protocol, are load bearing here). Fixtures live at `../oriel/fixtures/**` and are the spec. Never edit a fixture or the protocol schema to make a test pass. Stop and ask.

## Tools
Use the context7 MCP first for library documentation (Filament, shadcn-vue, reka-ui, Inertia, vue-sonner, spatie). Use the web only for what context7 cannot serve, such as GitHub source trees and live demo sites.

## Standing rules (project brief)
2. UI components are CLI-vendored via `npx shadcn-vue@latest add <name>` where the registry has them, never hand reimplemented as a lookalike. Vendored files under `ui/**` stay byte-identical and carry no Oriel imports. All wire semantics live in the `Oriel*` adapters. Any unavoidable vendored edit must be comment-marked, listed, and justified.
3. Any UI-affecting change ships with two verification layers before the report: (a) Pest browser tests in the playground covering the behaviour (the automated regression net), and (b) an agent-browser visual self-review in light and dark with a critical composition review and fixes applied (the design judgment). Neither substitutes for the other. Only irreducible judgment calls escalate. And (c): when a wire flag changes LAYOUT (`contained`, `scrollable`, `collapsed`, footer/aside, flex direction), the test asserts computed geometry, meaning resolved padding, scroll extents, track counts, or painted positions, never presence. Presence and axe both pass on a visually broken box, which is exactly how the tabs list came to paint a scrollbar beside a list that fits and a collapsed section came to sit flush on its own bottom edge.
4. Work directly on `main`. Never branch. Commit in logical units. Never push.
5. Features ship with their docs, and any change that closes or moves a Filament parity gap updates the matching row(s) in `../oriel/docs/filament-parity.md` (the parity report lives in the core repo) in the same session.
6. A feature that depends on middleware Laravel disables under the testing environment (CSRF is the archetype: `PreventRequestForgery::runningUnitTests()`, and Pest's browser server runs the kernel in-process, so BOTH Pest layers are inside the exemption) cannot be proven by either Pest layer. It requires live verification, and the gap is recorded with the feature. Precedent: the ADR-0033 cell edit shipped green while 419ing on every real click, alongside the presence-versus-geometry precedent in rule 3(c).
7. A mutation check runs against COMMITTED work: commit the fix, then break it, then restore. `git checkout <file>` reverts the WHOLE file, so running it while that file still carries uncommitted session work destroys the fix along with the mutation (precedent: the ADR-0033 cell-edit CSRF session). If the work cannot be committed first, revert only the mutation hunk by hand.
8. A browser-layer mutation check must rebuild the PLAYGROUND assets, not only the renderer: the playground serves a pre-built bundle, so a renderer-only rebuild leaves the mutation unobserved and yields a false verdict (precedent: ADR-0037's table-namespacing check).
9. When the behaviour under test is something the CLIENT does, assert the REQUEST the client makes (headers, URL, payload), not only the resulting DOM, which the server may produce identically either way. Precedent: ADR-0039's mutation A left 18 browser tests green while the feature was broken.
10. When annotating whether Oriel can express a Filament capability, ask where v5 does the work and whether Oriel owns that seam, not whether the method could be named. Precedent: ADR-0040's audit, where 4 of the 13 rows resting on one "convenience sugar" annotation failed, and every failure sat on a seam v5 owns and Oriel does not.
11. A regression test for a reported defect asserts the PROPERTY THAT WAS OBSERVED, meaning the visible state the reader actually described, never only an adjacent property that shares its vocabulary. Precedent: ADR-0043's message-versus-invalid split, where removing the row a failed submit blamed painted every surviving row red while `aria-invalid`, `data-invalid` and every class stayed correct, so a test named for the reported symptom passed on the live defect.

## Doctrine (2026-07-26)

Three lines that generalise corrections earlier sessions paid for. They bind the same way the standing rules do.

- **Parity is the floor, not the ceiling.** Mirror Filament v5's behaviour and naming wherever an equivalent exists, but omit its inert controls and fix its accessibility defects, and record each departure as a deliberate divergence in the ADR and in the parity row. Precedents: the DatePicker trigger carries the accessible name v5's trigger lacks, v5's dead column manager trigger was not reproduced, and the select all checkbox carries the label v5 leaves bare.
- **A suppression assertion needs a positive control.** "X is absent" passes just as happily when X is merely broken, so every assertion that something does not appear ships beside one that asserts it does appear under the conditions that should produce it.
- **Research decays, decisions keep.** An ADR's verified claims about Filament v5 were verified on the day they were written. A session executing against one of them re-verifies it against current v5 source and corrects the record in a dated amendment, rather than inheriting it.
- **A tool that cannot parse a file is not checking it.** A per-file parse error is a coverage hole, not a warning. The precedent is PHP-side (Pint under PHP 8.3 skipped the eight core files using an 8.4 construct outright, so a real violation inside one was reported nowhere), and it binds here too: any linter or type checker that reports a file as unparseable has stopped covering it, so the count of files actually checked is the thing to verify, never the exit code alone (2026-07-27).

## Checkpoint protocol and breaking changes (2026-07-17, protocol v3)

Group design decisions that need the maintainer by dependency and resolve them in rounds. Open the checkpoint with the round plan (how many rounds, which decisions in each) so the full decision surface is visible up front. Within a round, batch every decision that does not depend on an unanswered one; across rounds, ask serially and adapt each later round to the earlier verdicts. Each decision is a question with two or three labelled options, a one line trade off each, and a recommendation to elect. A sub question a verdict leaves open is restated once next round, then defaulted to the recommendation and recorded in the ADR. Additive stays the default before 1.0; a superior conflicting design is presented as a labelled BREAKING option (what breaks, migration cost, ADR plan) with Filament v5 shape as the tiebreaker, never executed silently. Full policy in `../oriel/docs/adr/0016-internal-architecture-conventions.md` (amendment 2026-07-17, protocol v3).

## The non-visit seam (2026-07-26, allowlist corrected 2026-07-27)
Network access in `src/**` lives only in the modules `tests/nonVisitSeam.test.ts` sanctions, and that guard fails the suite on any other call site. The allowlist is a single module, `lib/nonVisit.ts`: `lib/cellEdit.ts` was consolidated into it on 2026-07-26 and this line went stale naming both. A new non-visit call requires an ADR, not just a fetch: the shared ADR-0035 Part B failure classification is what stops a call site inventing its own silence, and it only holds if every call goes through the seam. The one request that cannot (a Precognition validate-only call, whose transport belongs to `laravel-precognition`) speaks the same classification through `lib/precognition.ts`, per the ADR-0035 amendment of 2026-07-27.

## Import convention (Part 0a, 2026-07-17)
- Every cross-directory import in `src/**` and `tests/**` uses the `@/` alias, which maps to `src/` (`vite.config.ts` and `vitest.config.ts` resolve.alias, and the `tsconfig.json` `@/*` path, so it resolves under Vite, Vitest, and `vue-tsc` alike).
- A bare `./Name` is reserved for a same-directory sibling only; a subdirectory or parent directory is never reached through a relative `./` or `../` segment.
- Parent-relative (`../`) imports are forbidden outright. ESLint's `no-restricted-imports` (see below) enforces this.
- The vendored `src/components/ui/**` tree is exempt: it stays byte-identical to its `shadcn-vue` source and is excluded from both the convention and the ESLint config.
- In `tests/**`, the library barrel is imported as `@/index`, not a bare `@/` (verified to resolve identically under Vitest and `vue-tsc`).

## ESLint and the dist alias guard
- `eslint.config.js` is a flat config: `@eslint/js` recommended, `typescript-eslint` recommended, and `eslint-plugin-vue`'s `flat/recommended`, plus the `no-restricted-imports` rule enforcing the import convention above. `src/components/ui/**` and `dist/**` are ignored. `npm run lint` must be clean before any report.
- The vendored UI tree predates ESLint and has no Prettier or other formatter, so the purely cosmetic `eslint-plugin-vue` formatting rules (`vue/html-indent`, `vue/max-attributes-per-line`, `vue/singleline-html-element-content-newline`) are turned off rather than forced onto ~800 pre-existing locations; `vue/require-default-prop` is off because it does not understand the `defineProps<T>()` plus `withDefaults()` pattern used throughout. These overrides are documented inline in `eslint.config.js`.
- `npm run build` chains `check:alias` (`vite build && npm run check:alias`), which greps `dist/index.js` and `dist/index.d.ts` for the literal `@/` and fails the build if the alias leaked into the built output instead of being fully resolved.

## Green bar (all pass before any report)
- `npm test` (Vitest, happy-dom), `npm run typecheck` (vue-tsc), `npm run build` (which also runs the dist alias guard), `npm run lint` (ESLint).
- Tailwind does not run at build time. Class literals must survive verbatim into `dist/index.js`. After a build, grep new class strings in `dist` and confirm runtime deps stay externalised (no `node_modules/reka-ui` region appears in `dist/index.js`, so reka-ui and its subpaths import as bare specifiers rather than being bundled).
- Any renderer change that affects rendered output requires the playground browser suite green before the session ends: in `../oriel-playground`, `composer test:browser`. That suite now gates accessibility at the serious level (axe) on every page in both modes, per the ADR-0009 amendment, so a contrast regression on a rendered surface fails the suite. See `../oriel/docs/adr/0009-testing-strategy.md` and `../oriel/docs/adr/0010-theming.md`.

## Session baseline (lean, 2026-07-21)

A session's baseline is that HEAD equals origin/main and the latest CI run on origin is green, both confirmed read-only through gh. Local suites do not run at session start to prove a baseline. Two exceptions only: a repo with unpushed commits runs its local suite once at session start, and a session that will touch UI runs the playground browser suite lazily, immediately before the first UI-affecting change. Mid-session red attribution compares against the session-start commit on demand (stash the in-progress work), never via pre-runs. The end-of-session full green remains the completion bar.

The Cowork in-app browser pane is approval-blocked on *.test, so the rule 3 visual self-review runs on agent-browser; the capability table is retired to a one-line sanity check when a genuinely new surface appears.

## Continuous integration

CI mirrors the local green bar. A local green that fails CI is a CI bug to fix, not a gate to skip. `.github/workflows/ci.yml` runs `npm run lint`, `npm run typecheck`, `npm run test`, and `npm run build` (which chains the dist alias guard), plus an externalisation check that no reka-ui source is bundled into `dist/index.js` (reka-ui and its subpaths, such as `reka-ui/date`, stay external imports).

The fixture-rendering tests read Oriel's JSON fixtures through the ADR-0001 seam, so CI checks the core package out as a sibling and points `ORIEL_FIXTURES_DIR` at `oriel/fixtures` in the workspace. `orielphp/oriel` is private (ADR-0023 D3 amendment), so the default `GITHUB_TOKEN` cannot read the sibling. The `token: ${{ secrets.ORIEL_CHECKOUT_TOKEN || github.token }}` fallback on the checkout resolves to a fine-grained read-only PAT (Contents: Read on the sibling) set as the `ORIEL_CHECKOUT_TOKEN` secret, at the repository or org level; with it the workflow passes, and no workflow edit is needed to add, rotate, or remove the secret. The self-checkout keeps using the default token, which reads this repo's own private contents.

## Theming (ADR-0010)
- The vendored shadcn-vue style is pinned to `reka-nova` in `components.json` (`"style": "reka-nova"`). The playground host is deliberately `new-york-v4`, a mixed-style fixture; do not "align" them.
- Two raw CSS entries ship from `styles/` (added to `files`, exported as `@oriel/vue3/oriel.css` and `@oriel/vue3/tokens.css`). They are authored, never built: their `@source` / `@custom-variant` / `@theme` directives are resolved by the consumer's Tailwind pipeline, so never route them through `vite build`. `oriel.css`'s `@source "../dist"` depends on `styles/` and `dist/` shipping as siblings; verify with `npm pack` after any layout change.
- The extended palette (`success` / `warning` / `info`) renders as solid class overrides through the vendored `cn()` merge; the vendored `cva` stays untouched. Those class literals (`bg-success`, ...) must survive into `dist/index.js` or the host `@source` scan will not generate them.

## Notes
- Runtime deps (`reka-ui`, `@vueuse/core`, `clsx`, `tailwind-merge`, `class-variance-authority`) are externalised in the library build via the `vite.config.ts` rollup `external` array. New reka-ui primitives and subpaths (for example `reka-ui/date`, used by the vendored calendar) are covered by the `/^reka-ui(\/|$)/` external entry; a genuinely new package must be added there by hand.
- Adding a type: vendor the primitive, write the `Oriel*` adapter, register it in `src/registry.ts`, export it from `src/index.ts`, and for form fields add a `FIELD_DEFAULTS` entry in `OrielForm.vue`.
- Internal decomposition (ADR-0016): a large adapter may split into internal child components (the table's toolbar, filter-chips row, row-actions cell, and pagination bar under `src/components/table/`, and the shared `OrielConfirmDialog`). These are never registered and never exported, so they add no public surface; extract a region only when its own logic moves with it. TypeScript runs `strict` plus `noImplicitReturns` / `noFallthroughCasesInSwitch` / `noUnusedLocals` / `noUnusedParameters` / `noUncheckedIndexedAccess` (`npm run typecheck`).
