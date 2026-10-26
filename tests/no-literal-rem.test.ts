import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A literal rem size draws at the host's root size rather than the theme's, so on a host whose
 * root is not 16px (Bootstrap 3 sets 10px) it escapes the theme a host states in pixels: the
 * consumer trial drew the small button's text at 8px. Sizes are theme tokens or spacing steps.
 */
function grep(pattern: string): string {
    try {
        return execFileSync("git", ["grep", "-nE", pattern, "--", "src"], { cwd: resolve(__dirname, ".."), encoding: "utf8" });
    } catch {
        return "";
    }
}

describe("literal rem sizes", () => {
    it("are absent from the renderer's classes, the vendored components included", () => {
        expect(grep("text-\\[[0-9.]+rem\\]")).toBe("");
    });

    it("are found by the scan when present", () => {
        expect(grep("max-w-\\[calc\\(100%-2rem\\)\\]")).not.toBe("");
    });
});
