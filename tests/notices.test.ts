import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const notices = readFileSync(resolve(root, "NOTICES.md"), "utf8");
const rows = notices.split("\n").filter((line) => line.startsWith("|"));

describe("NOTICES.md", () => {
    const declared = [...Object.keys(pkg.dependencies), ...Object.keys(pkg.peerDependencies)];

    it.each(declared)("lists %s as a table row", (name) => {
        expect(rows.some((row) => row.includes(`\`${name}\``))).toBe(true);
    });

    it("carries the shadcn-vue MIT notice", () => {
        expect(notices).toContain("Copyright (c) 2023 unovue");
        expect(notices).toContain("Permission is hereby granted, free of charge");
    });

    it("carries the noUiSlider MIT notice", () => {
        expect(notices).toContain("Copyright (c) 2019 Léon Gersen");
    });

    it("ships with the package", () => {
        expect(pkg.files).toContain("NOTICES.md");
    });
});
