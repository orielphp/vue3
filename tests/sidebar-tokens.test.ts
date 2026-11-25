import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// ADR-0154 D6: a host that imports only oriel.css gets a styled sidebar, so every --sidebar-* token
// the vendored sidebar reads has a fallback in the oriel-tokens layer, in light and dark, and a
// --color-sidebar* utility in @theme inline. A host's unlayered definition wins by the layer.
const read = (path: string) => readFileSync(resolve(__dirname, "..", path), "utf8");

const oriel = read("styles/oriel.css");
const tokens = read("styles/tokens.css");

const sidebarSources = import.meta.glob("../src/components/ui/sidebar/*", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** The sidebar utilities the vendored sources use, mapped back to their token names. */
function usedTokens(): string[] {
    const used = new Set<string>();

    for (const source of Object.values(sidebarSources)) {
        for (const match of source.matchAll(/-(sidebar(?:-[a-z]+)*)\b/g)) {
            if (!match[1]!.startsWith("sidebar-width")) {
                used.add(`--${match[1]}`);
            }
        }
    }

    return [...used].sort();
}

const layer = oriel.slice(oriel.indexOf("@layer oriel-tokens"));
const block = (css: string, mode: ":root" | ".dark") => new RegExp(`\\${mode}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
const theme = /@theme inline\s*\{([^}]*)\}/.exec(oriel)?.[1] ?? "";

describe("sidebar tokens", () => {
    it("finds the tokens the vendored sidebar reads, so the checks below are not vacuous", () => {
        expect(usedTokens()).toEqual(expect.arrayContaining(["--sidebar", "--sidebar-accent", "--sidebar-border", "--sidebar-foreground", "--sidebar-ring"]));
    });

    it.each([":root", ".dark"] as const)("falls back to upstream's value for every one in %s, inside the layer", (mode) => {
        for (const name of usedTokens()) {
            const ours = new RegExp(`${name}:\\s*([^;]+);`).exec(block(layer, mode))?.[1];

            expect(ours, name).toBeDefined();
            expect(ours).toBe(new RegExp(`${name}:\\s*([^;]+);`).exec(block(tokens.slice(tokens.indexOf(mode === ":root" ? ":root" : ".dark")), mode))?.[1]);
        }
    });

    it("maps every one to a colour utility in @theme inline", () => {
        for (const name of usedTokens()) {
            expect(theme).toContain(`--color-${name.slice(2)}: var(${name});`);
        }
    });
});
