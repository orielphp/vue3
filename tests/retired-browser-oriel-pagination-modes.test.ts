import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// Lower homes for the renderer halves of the playground's OrielPaginationModesTest: two tables on
// one page, each paging on its own namespaced key. The rows each page answers are the server's.

const table = (id: string, pagination: Record<string, unknown>) =>
    mount(OrielNodeRenderer, {
        props: { node: { type: "table", props: { id, queryStringIdentifier: id, columns: [{ key: "name", label: "Name" }], rows: [{ _key: "1", name: "Step 8" }], pagination } } as OrielNode },
    });

const lastQuery = () => new URL(String(hoisted.get.mock.calls.at(-1)?.[0]), "http://x").searchParams;

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/oriel-pagination");
});

describe("the pagination modes page (OrielPaginationModesTest)", () => {
    it("pages the simple table by number with Previous and Next only", async () => {
        const first = table("activity", { page: 1, perPage: 5, pageOptions: [5], hasMorePages: true });

        expect(first.find('[data-slot="table-pagination-summary"], [data-slot="pagination-item"]').exists()).toBe(false);
        expect(first.find('[data-slot="table-pagination-previous"]').exists()).toBe(false);

        await first.get('[data-slot="table-pagination-next"]').trigger("click");
        expect(lastQuery().get("activity[page]")).toBe("2");

        const last = table("activity", { page: 2, perPage: 5, pageOptions: [5] });

        expect(last.find('[data-slot="table-pagination-next"]').exists()).toBe(false);

        await last.get('[data-slot="table-pagination-previous"]').trigger("click");
        expect(lastQuery().get("activity[page]")).toBe("1");
    });

    it("pages the cursor table by an opaque token on its own page key, and back", async () => {
        window.history.replaceState({}, "", "/oriel-pagination?activity%5Bpage%5D=2");
        const ledger = table("ledger", { perPage: 5, pageOptions: [5], previousCursor: "eyJwcmV2Ijox", nextCursor: "eyJuZXh0Ijox" });

        await ledger.get('[data-slot="table-pagination-next"]').trigger("click");
        expect(lastQuery().get("ledger[page]")).toBe("eyJuZXh0Ijox");
        // The other table's page key is carried as it was, never rewritten.
        expect(lastQuery().get("activity[page]")).toBe("2");

        await ledger.get('[data-slot="table-pagination-previous"]').trigger("click");
        expect(lastQuery().get("ledger[page]")).toBe("eyJwcmV2Ijox");
    });
});
