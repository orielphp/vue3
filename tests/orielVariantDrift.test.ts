import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// A drift guard for the reka-nova variant layer. The vendored ui/** sources use shorthand data-*
// state variants (data-open, data-checked, data-inset, ...), and Tailwind needs a matching
// @custom-variant for each. The host defines none (the playground declares only `dark`), so
// styles/oriel.css must cover every shorthand data-* variant the vendored tree uses, or those
// classes silently no-op. This fails when a vendored component uses one oriel.css has not
// harvested.
//
// Blind spots: it scans only .vue files under ui/**; it tracks data-* variants only, not aria-*;
// it ignores the bracketed form (data-[state=open]), which Tailwind generates natively; and it
// assumes oriel.css is the sole provider.

const uiSources = import.meta.glob("../src/components/ui/**/*.vue", {
    query: "?raw",
    import: "default",
    eager: true,
}) as Record<string, string>;

// import.meta.glob needs a wildcard, so the single theming entry is read straight
// from disk relative to this test file.
const orielCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../styles/oriel.css"), "utf8");

// shadcn-vue's own stylesheet, where its sources' custom utilities (no-scrollbar, ...) are defined.
const shadcnCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../node_modules/shadcn-vue/dist/tailwind.css"), "utf8");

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

describe("styles/oriel.css shadcn-vue utility coverage (drift guard)", () => {
    it("defines every shadcn-vue @utility the vendored ui/** sources use, so none is a silent no-op", () => {
        const upstream = [...shadcnCss.matchAll(/@utility\s+([a-z0-9-]+)\s*\{/g)].map((match) => match[1]!);
        const used = upstream.filter((name) => Object.values(uiSources).some((source) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(source)));
        const defined = new Set([...orielCss.matchAll(/@utility\s+([a-z0-9-]+)/g)].map((match) => match[1]!));

        expect(upstream).toContain("no-scrollbar");
        expect(used).toContain("no-scrollbar");
        expect(used.filter((name) => !defined.has(name))).toEqual([]);
    });
});
