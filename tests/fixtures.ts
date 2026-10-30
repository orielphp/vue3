import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");

export const fixturesDir = path.resolve(
    repoRoot,
    process.env.ORIEL_FIXTURES_DIR ?? "../oriel/fixtures",
);

/**
 * Every fixture file, recursively, as paths relative to the fixtures dir (e.g. "nodes/badge.json").
 */
export function fixtureFiles(): string[] {
    return readdirSync(fixturesDir, { recursive: true, encoding: "utf8" })
        .filter((entry) => entry.endsWith(".json"))
        .map((entry) => entry.split(path.sep).join("/"))
        .sort();
}

export function loadFixture<T>(relativePath: string): T {
    return JSON.parse(readFileSync(path.join(fixturesDir, relativePath), "utf8")) as T;
}
