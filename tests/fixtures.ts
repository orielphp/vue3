import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "..");

export const fixturesDir = path.resolve(
    repoRoot,
    process.env.ORIEL_FIXTURES_DIR ?? "../oriel/fixtures",
);

const fixturesPresent = statSync(fixturesDir, { throwIfNoEntry: false })?.isDirectory() ?? false;

if (!fixturesPresent) {
    console.warn(`Oriel fixtures not found at ${fixturesDir}: the tests that read them are skipped.`);
}

/**
 * A describe that skips, rather than fails, when the fixtures dir is absent (CI's reduced lane has
 * no sibling checkout). Only what reads a fixture goes inside one.
 */
export const describeWithFixtures = fixturesPresent ? describe : describe.skip;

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
