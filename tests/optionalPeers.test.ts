import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// An application may leave an optional peer uninstalled, and Vite then stands in a stub that has
// only a default export. A static named import or re-export of the peer fails that build, so src/
// takes it as a namespace, through import(), or as types only.
const sources = import.meta.glob("../src/**/*.{ts,vue}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const { peerDependenciesMeta } = JSON.parse(readFileSync(resolve(__dirname, "../package.json"), "utf8")) as { peerDependenciesMeta: Record<string, { optional?: boolean }> };

const optional = Object.entries(peerDependenciesMeta)
    .filter(([, meta]) => meta.optional)
    .map(([name]) => name);

const STATEMENT = /^[ \t]*(?:import|export)\s+([^;'"]*?)\s*from\s*["']([^"']+)["']/gm;

function namesValues(clause: string): boolean {
    const braces = /\{([^}]*)\}/.exec(clause);

    return !clause.startsWith("type ")
        && braces !== null
        && braces[1]!.split(",").some((name) => name.trim() !== "" && !name.trim().startsWith("type "));
}

describe("optional peer dependencies", () => {
    it("are never imported or re-exported by name", () => {
        const offenders = Object.entries(sources).flatMap(([file, source]) =>
            [...source.matchAll(STATEMENT)]
                .filter(([, clause, from]) => optional.some((name) => from === name || from!.startsWith(`${name}/`)) && namesValues(clause!))
                .map(([statement]) => `${file}: ${statement}`),
        );

        expect(Object.keys(sources).length).toBeGreaterThan(0);
        expect(offenders).toEqual([]);
    });
});
