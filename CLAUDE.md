# @oriel/vue3 (renderer)

Reference Vue 3 renderer for the Oriel wire protocol. Two layers: CLI-vendored shadcn-vue sources under `src/components/ui/**`, and thin `src/components/Oriel*.vue` adapters that map wire props, children, and slots onto them. The registry maps a node `type` to an adapter.

## Read first
- The ADRs in the sibling repo `../oriel/docs/adr/**` (0003 sourcing and styling, and 0002 protocol, are load bearing here). Fixtures live at `../oriel/fixtures/**` and are the spec. Never edit a fixture or the protocol schema to make a test pass. Stop and ask.

## Standing rules (project brief)
2. UI components are CLI-vendored via `npx shadcn-vue@latest add <name>` where the registry has them, never hand reimplemented as a lookalike. Vendored files under `ui/**` stay byte-identical and carry no Oriel imports. All wire semantics live in the `Oriel*` adapters. Any unavoidable vendored edit must be comment-marked, listed, and justified.
3. Any UI-affecting change ships with two verification layers before the report: (a) Pest browser tests in the playground covering the behaviour (the automated regression net), and (b) an agent-browser visual self-review in light and dark with a critical composition review and fixes applied (the design judgment). Neither substitutes for the other. Only irreducible judgment calls escalate.
4. Work directly on `main`. Never branch. Commit in logical units. Never push.

## Green bar (all pass before any report)
- `npm test` (Vitest, happy-dom), `npm run typecheck` (vue-tsc), `npm run build`.
- Tailwind does not run at build time. Class literals must survive verbatim into `dist/index.js`. After a build, grep new class strings in `dist` and confirm runtime deps stay externalised (`rg -c 'reka-ui' dist/index.js` returns 1).
- Any renderer change that affects rendered output requires the playground browser suite green before the session ends: in `../oriel-playground`, `composer test:browser`. See `../oriel/docs/adr/0009-testing-strategy.md`.

## Notes
- Runtime deps (`reka-ui`, `@vueuse/core`, `clsx`, `tailwind-merge`, `class-variance-authority`) are externalised in the library build via the `vite.config.ts` rollup `external` array. New reka-ui primitives are already covered by the bare `"reka-ui"` entry; a genuinely new package must be added there by hand.
- Adding a type: vendor the primitive, write the `Oriel*` adapter, register it in `src/registry.ts`, export it from `src/index.ts`, and for form fields add a `FIELD_DEFAULTS` entry in `OrielForm.vue`.
