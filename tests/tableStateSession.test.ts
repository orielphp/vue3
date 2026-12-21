import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), replace: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, replace: hoisted.replace } }));

import { useOrielTableState } from "@/composables/orielTableState";

type TableState = ReturnType<typeof useOrielTableState>;

function mountTableState(options: Record<string, unknown>): TableState {
    let state!: TableState;

    mount(
        defineComponent({
            setup() {
                state = useOrielTableState(options);

                return () => null;
            },
        }),
    );

    return state;
}

describe("table state in the session", () => {
    beforeEach(() => {
        hoisted.get.mockClear();
        hoisted.replace.mockClear();
        window.history.replaceState({}, "", "/posts");
    });

    it("replaces the address with what the server restored, without a visit", () => {
        mountTableState({ id: "posts", queryStringIdentifier: "posts", restoredQuery: { "posts[sort]": "-name", "posts[filter][role][values][0]": "admin" } });

        expect(hoisted.get).not.toHaveBeenCalled();
        expect(hoisted.replace).toHaveBeenCalledTimes(1);

        const options = hoisted.replace.mock.calls[0]![0] as { url: string; preserveState: boolean; preserveScroll: boolean };
        const params = new URL(options.url, "http://localhost").searchParams;

        expect(params.get("posts[sort]")).toBe("-name");
        expect(params.get("posts[filter][role][values][0]")).toBe("admin");
        expect(options.preserveState).toBe(true);
        expect(options.preserveScroll).toBe(true);
    });

    it("keeps what the address already carries", () => {
        window.history.replaceState({}, "", "/posts?other[sort]=title");

        mountTableState({ id: "posts", queryStringIdentifier: "posts", restoredQuery: { "posts[sort]": "-name" } });

        const params = new URL((hoisted.replace.mock.calls[0]![0] as { url: string }).url, "http://localhost").searchParams;

        expect(params.get("other[sort]")).toBe("title");
        expect(params.get("posts[sort]")).toBe("-name");
    });

    it("replaces nothing when the server restored nothing", () => {
        mountTableState({ id: "posts", queryStringIdentifier: "posts" });

        expect(hoisted.replace).not.toHaveBeenCalled();
    });

    it("marks its own state visits with the table id, so the server can tell a clear from an arrival", () => {
        const state = mountTableState({ id: "posts", queryStringIdentifier: "posts" });

        state.setSort("name", "asc");

        expect((hoisted.get.mock.calls[0]![2] as { headers: Record<string, string> }).headers["X-Oriel-Table"]).toBe("posts");
    });

    it("sends the next visit from the restored address, so a sort keeps the restored filter", () => {
        const state = mountTableState({ id: "posts", queryStringIdentifier: "posts", restoredQuery: { "posts[filter][role][values][0]": "admin" } });

        window.history.replaceState({}, "", (hoisted.replace.mock.calls[0]![0] as { url: string }).url);
        state.setSort("name", "asc");

        const params = new URL(hoisted.get.mock.calls[0]![0] as string, "http://localhost").searchParams;

        expect(params.get("posts[filter][role][values][0]")).toBe("admin");
        expect(params.get("posts[sort]")).toBe("name");
    });
});
