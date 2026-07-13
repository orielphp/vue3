import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");

export const fixturesDir = path.resolve(
    repoRoot,
    process.env.ORIEL_FIXTURES_DIR ?? "../oriel/fixtures",
);
