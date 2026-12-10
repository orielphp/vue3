# @orielphp/vue3 (renderer)

Reference Vue 3 renderer for the Oriel wire protocol. Two layers: CLI-vendored shadcn-vue sources under `src/components/ui/**`, and thin `src/components/Oriel*.vue` adapters that map wire props, children and slots onto them. The registry maps a node `type` to an adapter.

@../oriel/docs/agents.md

If rules 1 to 13 are not loaded (worktree or clone without a sibling oriel), read the oriel repository's docs/agents.md first.

## Renderer conventions
- **Markup sinks.** This repository owns the three `v-html` sites (`OrielCodeEntry.vue`, `table/OrielTableCell.vue` and the markdown editor's server preview in `OrielMarkdownEditor.vue`, whose source is reader typed text, belted by core's `MarkdownRenderer`) and the editors' parsers. A client-side parser is a second reading of the same stored value, so its allowlist is narrowed to the display belt's (the rich editor's link schemes match the sanitizer's three).
- **Non-visit seam.** Network access in `src/**` happens only in `lib/nonVisit.ts` (plus `lib/precognition.ts` for Precognition's own transport), enforced by `tests/nonVisitSeam.test.ts`. A new non-visit call needs an ADR (ADR-0035 Part B failure classification).
- **Imports.** Cross-directory imports use the `@/` alias (maps to `src/`); a bare `./Name` is for same-directory siblings only; `../` is forbidden (ESLint `no-restricted-imports`). Tests import the barrel as `@/index`. `src/components/ui/**` is exempt.
- **Adding a type.** Vendor the primitive, write the `Oriel*` adapter, and register it in `src/registry.ts` (form fields pass their `fieldDefault` resolver to `register()`). Export from `src/index.ts` only a host-mounted surface whose props are a public contract (ADR-0052 D2); registry-only components stay unexported.
- **Families (ADR-0175).** The table and every form component (the form, each field, the wizard, the builder, the repeater and their items) are not imported by the registry: each is a `lazyFamily` entry in `src/registry.ts` over `src/families/table.ts` or `src/families/form.ts`, one chunk per family. A new field adapter is exported from `src/families/form.ts`, never imported statically by the registry or by any component outside the family (`check:families` fails the build on a stray static import). A tree that carries a member holds its draw until the chunk lands; unit tests get the families from the setup file's `loadLazyComponents()`.
- **Decomposition.** A large adapter may split into internal children (for example under `src/components/table/`). They are never registered or exported (ADR-0016).
- **Externals.** Runtime deps stay external through the `external` array in `vite.config.ts`, which is the list. reka-ui subpaths are covered by `/^reka-ui(\/|$)/`; a new package is added by hand.
- **Theming (ADR-0010).** The vendored style is `reka-nova` (`components.json`); the playground host is deliberately `new-york-v4`, so do not align them. `styles/oriel.css` and `styles/tokens.css` are authored, never built, and resolved by the consumer's Tailwind; `oriel.css`'s `@source "../dist"` needs `styles/` and `dist/` shipped as siblings (check with `npm pack`).

## Green bar (all pass before any report)
- `npm test` (Vitest, happy-dom), `npm run typecheck` (vue-tsc, strict), `npm run lint` (ESLint flat config; `ui/**` and `dist/**` ignored; three type aware rules, `no-floating-promises`, `no-misused-promises` and `switch-exhaustiveness-check`, run on `src/**/*.{ts,vue}` and `tests/**/*.ts`, so a promise is awaited or marked `void`, never dropped).
- `npm run build`, which chains five dist guards: `check:alias` (no `@/` left in `dist`), `check:classes` (every Tailwind class literal survives into `dist/index.js`, since Tailwind runs in the host), `check:externals` (no bundled ProseMirror, Tiptap or cropperjs source) and `check:exports` (`dist/index.d.ts` exports no component the default registry resolves, ADR-0052 D2) and `check:families` (no member of the table or form family is in the static import graph of `dist/index.js`, ADR-0175). CI also checks that no reka-ui source is bundled.
- A change that affects rendered output needs the playground browser suite green before the session ends: `composer test:browser` in `../oriel-playground`. It gates axe at serious level on every page in both modes (ADR-0009).

## Continuous integration
`.github/workflows/ci.yml` runs lint, typecheck, test and build. It checks out core as a sibling for its fixtures (`ORIEL_FIXTURES_DIR`). Without the sibling token (fork PRs) a reduced lane runs and the fixture-reading blocks under `describeWithFixtures` skip, so fixture conformance is not covered there; a missing token where one should exist fails a loud guard step.
