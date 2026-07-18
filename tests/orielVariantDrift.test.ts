import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// A drift guard for the reka-nova variant layer (ADR-0010 / ADR-0027 stabilization).
// The vendored ui/** sources are byte-identical to shadcn-vue's reka-nova style,
// whose class names use shorthand data-* state variants (data-open, data-checked,
// data-inset, ...). Tailwind cannot generate a shorthand data-* variant on its
// own; each needs a matching @custom-variant. The host defines none of these (the
// playground declares only the `dark` variant), so styles/oriel.css is the sole
// source and must cover every shorthand data-* variant the vendored tree uses, or
// those classes silently no-op (a select placeholder that never dims, a dropdown
// inset that never indents). This test fails when a vendored component starts
// using a shorthand data-* variant that oriel.css has not harvested.
//
// Blind spots (recorded, not hidden): it scans only .vue files under ui/**; it
// tracks data-* variants only, not aria-*; it deliberately ignores the bracketed
// arbitrary form (data-[state=open]), which Tailwind generates natively and needs
// no @custom-variant; and it assumes oriel.css is the sole provider (true while a
// host adds none of its own, as verified against the playground).

const uiSources = import.meta.glob("../src/components/ui/**/*.vue", {
    query: "?raw",
    import: "default",
    eager: true,
}) as Record<string, string>;

// import.meta.glob needs a wildcard, so the single theming entry is read straight
// from disk relative to this test file.
const orielCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../styles/oriel.css"), "utf8");

// Matches a shorthand data-* variant `data-<name>:` (optionally composed under
// group-/peer-/in-/not-), capturing <name>. The `[a-z]` after `data-` excludes
// the bracketed `data-[...]` form, and the `(?=:)` lookahead excludes a bare
// attribute reference inside an arbitrary selector (`[data-today]`), which is
// followed by `]`, not `:`.
const SHORTHAND_DATA_VARIANT = /(?:group-|peer-|in-|not-)?data-([a-z][a-z0-9-]*)(?=:)/g;

function usedDataVariants(): string[] {
    const used = new Set<string>();

    for (const source of Object.values(uiSources)) {
        for (const match of source.matchAll(SHORTHAND_DATA_VARIANT)) {
            used.add(`data-${match[1]}`);
        }
    }

    return [...used].sort();
}

function definedCustomVariants(): Set<string> {
    const defined = new Set<string>();

    for (const match of orielCss.matchAll(/@custom-variant\s+([a-z0-9-]+)/g)) {
        defined.add(match[1]!);
    }

    return defined;
}

describe("styles/oriel.css reka-nova variant coverage (drift guard)", () => {
    it("scans a non-empty vendored ui/** tree", () => {
        expect(Object.keys(uiSources).length).toBeGreaterThan(0);
        expect(orielCss).toContain("@custom-variant");
    });

    it("defines a @custom-variant for every shorthand data-* variant the vendored ui/** sources use", () => {
        const defined = definedCustomVariants();
        const missing = usedDataVariants().filter((variant) => !defined.has(variant));

        expect(missing, `shorthand data-* variants used in ui/** with no @custom-variant in oriel.css: ${missing.join(", ") || "(none)"}`).toEqual([]);
    });
});
