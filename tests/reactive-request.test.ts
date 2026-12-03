import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { post: hoisted.post } }));

import type { OrielParentLink } from "@/composables/orielParents";
import { modalIdentityOf, modalScopeBody, postReactive } from "@/lib/reactiveRequest";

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

// The identity a modal's round trip names (AR-6 step b): which action, record and parents, built
// once from the node for the mount pass and the modal alike.
describe("modalIdentityOf", () => {
    it("names the action by its reactiveKey where core sends one, else its key", () => {
        expect(modalIdentityOf({ type: "action", key: "edit", props: { reactiveKey: "table.edit" } }).action).toBe("table.edit");
        expect(modalIdentityOf({ type: "action", key: "edit", props: {} }).action).toBe("edit");
        expect(modalIdentityOf({ type: "action", props: {} }).action).toBeUndefined();
    });

    it("reads the record only as a string and the outer rows only as an array", () => {
        expect(modalIdentityOf({ type: "action", key: "a", props: { record: "7", outerRecords: ["1", "2"] } })).toMatchObject({ record: "7", outerRecords: ["1", "2"] });
        expect(modalIdentityOf({ type: "action", key: "a", props: { record: 7, outerRecords: "1" } })).toMatchObject({ record: undefined, outerRecords: [] });
    });
});

describe("modalScopeBody", () => {
    const link = { key: "edit", state: () => ({ name: "a" }) } as unknown as OrielParentLink;

    it("names the action alone when nothing else is known", () => {
        expect(modalScopeBody({ action: "edit", outerRecords: [] }, [])).toEqual({ action: "edit" });
    });

    it("names the region, the record, a non empty list of outer rows and the parents, in that order", () => {
        const body = modalScopeBody({ action: "edit", region: "main", record: "7", outerRecords: ["1"] }, [link]);

        expect(body).toEqual({
            action: "edit",
            region: "main",
            record: "7",
            outerRecords: ["1"],
            parents: [{ key: "edit", state: { name: "a" } }],
        });
        expect(Object.keys(body)).toEqual(["action", "region", "record", "outerRecords", "parents"]);
    });
});
