import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Inertia 3.10 (pull requests 3333 and 3344) moved the cancelling of a page's async requests from
 * the start of a visit to the moment the visit replaces the page, so an async post or an action
 * answering with the same page no longer cancels a deferred follow-up in flight, and a stale one
 * lands after it (inertiaCancelContract and deferred-loading-races findings 1 and 3 go red on 3.11).
 * Inertia's public API offers no way to cancel another request's async visit by URL (the router's
 * cancelAsyncRequestsFor is protected), so the peer range stops below 3.10 until the renderer owns
 * that rule.
 */
const read = (path: string) => JSON.parse(readFileSync(resolve(__dirname, "..", path), "utf8")) as { version: string; peerDependencies: Record<string, string> };

describe("the Inertia peer range", () => {
    it("admits no Inertia whose visits stopped cancelling the page's async requests", () => {
        expect(read("package.json").peerDependencies["@inertiajs/vue3"]).toBe(">=3.0.0 <3.10.0");
    });

    it("develops against an Inertia inside it", () => {
        const [major, minor] = read("node_modules/@inertiajs/core/package.json").version.split(".").map(Number);

        expect(major).toBe(3);
        expect(minor).toBeLessThan(10);
    });
});
