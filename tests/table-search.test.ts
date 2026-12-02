import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

// OrielTable drives Inertia visits through router.get; spy on it so the URL
// state changes can be asserted without an Inertia app.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const SEARCHABLE_TABLE = {
    id: "members",
    columns: [
        { key: "name", label: "Name", sortable: true, searchable: true },
        { key: "email", label: "Email", searchable: true },
    ],
    rows: [{ _key: "1", name: "Ada Lovelace", email: "ada@example.com" }],
    search: { enabled: true },
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

function renderTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

function firstVisitUrl(): string {
    return hoisted.get.mock.calls[0]![0] as string;
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/members");
});

describe("OrielTable search", () => {
    it("renders a search input only when search is enabled", () => {
        expect(renderTable(SEARCHABLE_TABLE).find('[data-slot="table-search"]').exists()).toBe(true);
        expect(renderTable({ ...SEARCHABLE_TABLE, search: undefined }).find('[data-slot="table-search"]').exists()).toBe(false);
    });

    it("debounces typing into a single navigate carrying the term and a page reset", async () => {
        vi.useFakeTimers();

        try {
            const wrapper = renderTable(SEARCHABLE_TABLE);
            const input = wrapper.find('[data-slot="table-search"] input');

            await input.setValue("ada");
            await input.setValue("adal");

            expect(hoisted.get).not.toHaveBeenCalled();

            vi.advanceTimersByTime(400);

            expect(hoisted.get).toHaveBeenCalledTimes(1);
            expect(firstVisitUrl()).toContain("search=adal");
            expect(firstVisitUrl()).toContain("page=1");
        } finally {
            vi.useRealTimers();
        }
    });

    it("clears the search param when the input is emptied", async () => {
        vi.useFakeTimers();

        try {
            const wrapper = renderTable({ ...SEARCHABLE_TABLE, search: { enabled: true, value: "ada" } });
            const input = wrapper.find('[data-slot="table-search"] input');

            await input.setValue("");
            vi.advanceTimersByTime(400);

            expect(hoisted.get).toHaveBeenCalledTimes(1);
            expect(firstVisitUrl()).not.toContain("search=");
            expect(firstVisitUrl()).toContain("page=1");
        } finally {
            vi.useRealTimers();
        }
    });

    it("shows a distinct no-results state with a reset when a search matches nothing", () => {
        const wrapper = renderTable({
            ...SEARCHABLE_TABLE,
            rows: undefined,
            search: { enabled: true, value: "zzz" },
            pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, pageOptions: [10, 25, 50] },
            emptyStateHeading: "No members yet",
        });

        expect(wrapper.text()).toContain("No records match");
        expect(wrapper.text()).not.toContain("No members yet");
        expect(wrapper.find('[data-slot="table-reset-filters"]').exists()).toBe(true);
    });

    it("keeps the true empty state when nothing is searched", () => {
        const wrapper = renderTable({
            ...SEARCHABLE_TABLE,
            rows: undefined,
            search: { enabled: true },
            pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, pageOptions: [10, 25, 50] },
            emptyStateHeading: "No members yet",
            emptyStateDescription: "Members you add will appear here.",
        });

        expect(wrapper.text()).toContain("No members yet");
        expect(wrapper.find('[data-slot="table-reset-filters"]').exists()).toBe(false);
    });

    it("resets the search from the no-results state", async () => {
        const wrapper = renderTable({
            ...SEARCHABLE_TABLE,
            rows: undefined,
            search: { enabled: true, value: "zzz" },
            pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, pageOptions: [10, 25, 50] },
        });

        await wrapper.find('[data-slot="table-reset-filters"]').trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(firstVisitUrl()).not.toContain("search=");
        expect(firstVisitUrl()).toContain("page=1");
    });
});

describe("an empty result from a column search alone", () => {
    const columnSearched = {
        ...SEARCHABLE_TABLE,
        columns: [
            { key: "name", label: "Name", searchable: true, individuallySearchable: true },
            { key: "email", label: "Email" },
        ],
        rows: [],
        pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, pageOptions: [10] },
    };

    it("draws the no-results state with its reset, not the true empty state", () => {
        const wrapper = renderTable({ ...columnSearched, columnSearches: { name: "zzz" } });

        expect(wrapper.find('[data-slot="table-empty-filtered"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-empty-state"]').exists()).toBe(false);
    });

    it("keeps the true empty state when every column search is blank, which is the positive control", () => {
        const wrapper = renderTable({ ...columnSearched, columnSearches: { name: "" } });

        expect(wrapper.find('[data-slot="table-empty-filtered"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-empty-state"]').exists()).toBe(true);
    });
});

describe("a late answer while the reader is still typing (R3-04)", () => {
    const columnSearched = {
        ...SEARCHABLE_TABLE,
        columns: [{ key: "name", label: "Name", searchable: true, individuallySearchable: true }],
    };

    async function reanswer(wrapper: ReturnType<typeof renderTable>, props: Record<string, unknown>) {
        await wrapper.setProps({ node: { type: "table", props } as OrielNode });
    }

    it("keeps what the global box holds when the answer to an earlier term lands", async () => {
        vi.useFakeTimers();

        try {
            const wrapper = renderTable(SEARCHABLE_TABLE);
            const input = wrapper.find('[data-slot="table-search"] input');

            await input.trigger("focus");
            await input.setValue("app");
            vi.advanceTimersByTime(400);
            await input.setValue("appl");
            await reanswer(wrapper, { ...SEARCHABLE_TABLE, search: { enabled: true, value: "app" } });

            expect((input.element as HTMLInputElement).value).toBe("appl");
        } finally {
            vi.useRealTimers();
        }
    });

    it("still takes a new server term into the global box when the reader is not typing", async () => {
        const wrapper = renderTable(SEARCHABLE_TABLE);
        const input = wrapper.find('[data-slot="table-search"] input');

        await reanswer(wrapper, { ...SEARCHABLE_TABLE, search: { enabled: true, value: "ada" } });

        expect((input.element as HTMLInputElement).value).toBe("ada");
    });

    it("keeps what a column box holds when the answer to an earlier term lands", async () => {
        vi.useFakeTimers();

        try {
            const wrapper = renderTable(columnSearched);
            const input = wrapper.find('[data-slot="table-column-search-name"]');

            await input.trigger("focus");
            await input.setValue("app");
            vi.advanceTimersByTime(400);
            await input.setValue("appl");
            await reanswer(wrapper, { ...columnSearched, columnSearches: { name: "app" } });

            expect((input.element as HTMLInputElement).value).toBe("appl");
        } finally {
            vi.useRealTimers();
        }
    });

    it("still takes a new server term into a column box when the reader is not typing", async () => {
        const wrapper = renderTable(columnSearched);
        const input = wrapper.find('[data-slot="table-column-search-name"]');

        await reanswer(wrapper, { ...columnSearched, columnSearches: { name: "ada" } });

        expect((input.element as HTMLInputElement).value).toBe("ada");
    });
});
