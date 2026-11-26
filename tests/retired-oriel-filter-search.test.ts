import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

/**
 * The per-column search input's request, retired from the playground browser suite
 * (tests/Browser/OrielFilterSearchTest.php). The composable's debounce is
 * tableStateDialect.test.ts; this is the input in the drawn row writing through it.
 */

installConsoleGuard();

const USERS = {
    id: "users",
    columns: [
        {
            key: "name",
            label: "Name",
            sortable: true,
            searchable: true,
            individuallySearchable: true,
        },
        {
            key: "email",
            label: "Email",
            searchable: true,
            individuallySearchable: true,
        },
    ],
    rows: [{ _key: "1", name: "Nova Adams", email: "adams@example.com" }],
    search: { enabled: true },
    pagination: {
        page: 1,
        perPage: 10,
        total: 1,
        lastPage: 1,
        pageOptions: [10],
    },
};

function params(): URLSearchParams {
    return new URL(hoisted.get.mock.calls.at(-1)![0] as string, "http://x").searchParams;
}

beforeEach(() => {
    hoisted.get.mockReset();
});

describe("a per-column search input", () => {
    it("writes its own column_search key, and no other column's", async () => {
        vi.useFakeTimers();

        try {
            window.history.replaceState({}, "", "/oriel-users");
            const wrapper = mount(OrielNodeRenderer, {
                props: { node: { type: "table", props: USERS } as OrielNode },
            });

            await wrapper.get('[data-slot="table-column-search-name"]').setValue("nova");
            expect(hoisted.get).not.toHaveBeenCalled();
            vi.advanceTimersByTime(400);

            expect(hoisted.get).toHaveBeenCalledTimes(1);
            expect(params().get("column_search[name]")).toBe("nova");
            expect(params().has("column_search[email]")).toBe(false);
            expect(params().has("search")).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it("keeps the sort already on the URL and resets the page", async () => {
        vi.useFakeTimers();

        try {
            window.history.replaceState({}, "", "/oriel-users?sort=-name&page=2");
            const wrapper = mount(OrielNodeRenderer, {
                props: {
                    node: {
                        type: "table",
                        props: { ...USERS, sort: { column: "name", direction: "desc" } },
                    } as OrielNode,
                },
            });

            await wrapper.get('[data-slot="table-column-search-email"]').setValue("example");
            vi.advanceTimersByTime(400);

            expect(params().get("column_search[email]")).toBe("example");
            expect(params().get("sort")).toBe("-name");
            expect(params().get("page")).toBe("1");
        } finally {
            vi.useRealTimers();
        }
    });
});
