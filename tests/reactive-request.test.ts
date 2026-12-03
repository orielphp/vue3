import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { post: hoisted.post } }));

import { postReactive } from "@/lib/reactiveRequest";

beforeEach(() => {
    hoisted.post.mockReset();
    window.history.replaceState({}, "", "/members?sort=name&tab=billing");
});

// What every reactive round trip shares (AR-6): the page's query merged onto the endpoint, the
// four preserve flags and the body as the caller built it. The rest stays the caller's.
describe("postReactive", () => {
    it("merges the page's query onto the endpoint and passes the body through unchanged", () => {
        const body = { _oriel_reactive: { state: { name: "a" } } };

        postReactive("/members/_oriel/reactive?tab=other", body, {});

        expect(hoisted.post).toHaveBeenCalledTimes(1);

        const [url, sent] = hoisted.post.mock.calls[0]!;

        // The endpoint's own parameter wins over the page's.
        expect(url).toBe("/members/_oriel/reactive?tab=other&sort=name");
        expect(sent).toBe(body);
    });

    it("keeps the page, its scroll, its errors and its address", () => {
        postReactive("/x", {}, {});

        expect(hoisted.post.mock.calls[0]![2]).toEqual({ preserveState: true, preserveScroll: true, preserveErrors: true, preserveUrl: true });
    });

    it("hands the caller's own options through and lets none of them turn a flag off", () => {
        const onStart = vi.fn();

        postReactive("/x", {}, { only: ["envelope"], async: true, headers: { "X-Oriel-Loaded": "a" }, onStart, preserveUrl: false } as never);

        expect(hoisted.post.mock.calls[0]![2]).toEqual({
            only: ["envelope"],
            async: true,
            headers: { "X-Oriel-Loaded": "a" },
            onStart,
            preserveState: true,
            preserveScroll: true,
            preserveErrors: true,
            preserveUrl: true,
        });
    });
});
