import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Inertia 3.10 (pull requests 3333 and 3344) moved the cancelling of a page's async requests from
 * the start of a visit to the moment the visit replaces the page. The renderer cancels its own
 * follow-ups at the start itself (`orielFollowUp`), so 3.10 and later are admitted; the contract
 * and race tests pass on 3.7.0, 3.9.1 and 3.11.0. The floor is 3.7.0, the first release whose
 * visits leave an async post to another path running: on 3.0.0 to 3.6.1 inertiaCancelContract goes red.
 */
const read = (path: string) => JSON.parse(readFileSync(resolve(__dirname, "..", path), "utf8")) as { version: string; peerDependencies: Record<string, string> };

describe("the Inertia peer range", () => {
    it("admits every Inertia 3 from the release that leaves an async post to another path running", () => {
        expect(read("package.json").peerDependencies["@inertiajs/vue3"]).toBe("^3.7.0");
    });

    it("develops against an Inertia inside it", () => {
        const [major, minor] = read("node_modules/@inertiajs/core/package.json").version.split(".").map(Number);

        expect(major).toBe(3);
        expect(minor).toBeGreaterThanOrEqual(7);
    });
});
