import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: hoisted.get, visit: hoisted.visit },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { Select } from "@/components/ui/select";
import OrielTableFilters from "@/components/table/OrielTableFilters.vue";
import OrielTableSortControl from "@/components/table/OrielTableSortControl.vue";
import { installConsoleGuard } from "./console-guard";

/**
 * The notifications reader's client half, retired from the playground browser suite
 * (tests/Browser/OrielNotificationsTest.php): the request each control makes, and the
 * disclosure's visibility. The tree mirrors what App\Tables\NotificationsTable sends.
 */

installConsoleGuard();
enableAutoUnmount(afterEach);

const ROWS = [
    {
        _key: "a",
        _url: "/oriel-notifications/a",
        "data.title": "Nightly backup finished",
        "data.body": "Archived.",
        read_at: "Unread",
    },
    {
        _key: "b",
        _url: "/oriel-notifications/b",
        "data.title": "Weekly digest",
        "data.body": "",
        read_at: "Read",
    },
];

function inbox(overrides: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "notifications",
            columnsLayout: true,
            columns: [
                {
                    type: "split",
                    from: "sm",
                    children: [
                        {
                            type: "stack",
                            space: 1,
                            children: [{ key: "data.title" }, { key: "data.body" }],
                        },
                        {
                            type: "stack",
                            align: "end",
                            grow: false,
                            children: [
                                { key: "read_at", label: "Read", sortable: true },
                                { key: "created_at", label: "Received", sortable: true },
                            ],
                        },
                    ],
                },
                {
                    type: "panel",
                    collapsible: true,
                    collapsed: true,
                    children: [{ key: "data.status" }],
                },
            ],
            rows: ROWS,
            pagination: {
                page: 1,
                perPage: 10,
                total: 2,
                lastPage: 1,
                pageOptions: [10],
            },
            translations: {
                search: "Find a notification",
                toggleRowDetails: "Details",
            },
            ...overrides,
        },
    };
}

function lastVisitUrl(): string {
    return hoisted.get.mock.calls.at(-1)![0] as string;
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/oriel-notifications");
});

describe("the sort control that replaced the header", () => {
    it("writes the chosen column to the URL sort", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: inbox() } });

        wrapper.getComponent(OrielTableSortControl).findComponent(Select).vm.$emit("update:modelValue", "created_at");
        await nextTick();

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(new URL(lastVisitUrl(), "http://x").searchParams.get("sort")).toBe("created_at");
    });

    it("writes a descending direction as the minus-prefixed sort", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: inbox({ sort: { column: "read_at", direction: "asc" } }) },
        });

        const [, direction] = wrapper.getComponent(OrielTableSortControl).findAllComponents(Select);
        direction!.vm.$emit("update:modelValue", "desc");
        await nextTick();

        expect(new URL(lastVisitUrl(), "http://x").searchParams.get("sort")).toBe("-read_at");
    });
});

describe("the read-state ternary filter", () => {
    const READ_FILTER = {
        name: "read",
        label: "Read state",
        type: "ternary",
        trueLabel: "Already read",
        falseLabel: "Still unread",
        placeholder: "All notifications",
    };

    async function applyTernary(choice: string, applied: Record<string, unknown> = {}): Promise<URL> {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: inbox({ filters: [{ ...READ_FILTER, value: applied }] }) },
        });

        await wrapper.get('[data-slot="table-filters-trigger"]').trigger("click");
        wrapper.getComponent(OrielTableFilters).findComponent(Select).vm.$emit("update:modelValue", choice);
        await nextTick();
        (document.body.querySelector('[data-slot="table-filters-apply"]') as HTMLElement).click();
        await nextTick();

        return new URL(lastVisitUrl(), "http://x");
    }

    it("cycles true, false and any through the URL", async () => {
        expect((await applyTernary("1")).searchParams.get("filter[read][value]")).toBe("1");
        expect((await applyTernary("0")).searchParams.get("filter[read][value]")).toBe("0");

        const any = await applyTernary("__any", { value: "0" });
        expect([...any.searchParams.keys()].some((key) => key.startsWith("filter[read]"))).toBe(false);
        expect(any.searchParams.get("page")).toBe("1");
    });
});

describe("search on blur", () => {
    const BLUR_SEARCH = {
        search: { enabled: true, onBlur: true, debounce: 900 },
    };

    it("names the box with the table's own placeholder", () => {
        const input = mount(OrielNodeRenderer, {
            props: { node: inbox(BLUR_SEARCH) },
        }).get('[data-slot="table-search"] input');

        expect(input.attributes("placeholder")).toBe("Find a notification");
        expect(input.attributes("aria-label")).toBe("Find a notification");
    });

    it("writes nothing while typing, then commits on Enter and on blur", async () => {
        vi.useFakeTimers();

        try {
            const input = mount(OrielNodeRenderer, {
                props: { node: inbox(BLUR_SEARCH) },
            }).get('[data-slot="table-search"] input');

            await input.setValue("backup");
            vi.advanceTimersByTime(5000);
            expect(hoisted.get).not.toHaveBeenCalled();

            await input.trigger("keydown", { key: "Enter" });
            expect(hoisted.get).toHaveBeenCalledTimes(1);
            expect(new URL(lastVisitUrl(), "http://x").searchParams.get("search")).toBe("backup");

            await input.setValue("digest");
            vi.advanceTimersByTime(5000);
            expect(hoisted.get).toHaveBeenCalledTimes(1);

            await input.trigger("blur");
            expect(hoisted.get).toHaveBeenCalledTimes(2);
            expect(new URL(lastVisitUrl(), "http://x").searchParams.get("search")).toBe("digest");
        } finally {
            vi.useRealTimers();
        }
    });

    it("debounces into the URL without the flag, the positive control", async () => {
        vi.useFakeTimers();

        try {
            const input = mount(OrielNodeRenderer, {
                props: { node: inbox({ search: { enabled: true, debounce: 900 } }) },
            }).get('[data-slot="table-search"] input');

            await input.setValue("backup");
            vi.advanceTimersByTime(900);
            expect(new URL(lastVisitUrl(), "http://x").searchParams.get("search")).toBe("backup");
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("selection on a record list", () => {
    const BULK = {
        toolbarActions: [
            {
                type: "bulk-action",
                props: { label: "Mark as read", action: "/oriel-notifications/read" },
            },
        ],
    };
    const MANY = {
        pagination: {
            page: 1,
            perPage: 2,
            total: 50,
            lastPage: 25,
            pageOptions: [2],
        },
    };

    it("offers no cross-page select-all under selectCurrentPageOnly, beside the same table that does", async () => {
        const declined = mount(OrielNodeRenderer, {
            props: { node: inbox({ ...BULK, ...MANY, selectCurrentPageOnly: true }) },
        });
        const offered = mount(OrielNodeRenderer, {
            props: { node: inbox({ ...BULK, ...MANY }) },
        });

        for (const wrapper of [declined, offered]) {
            await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
            expect(wrapper.get('[data-slot="table-selection-count"]').text()).toBe("1 selected");
        }

        expect(declined.find('[data-slot="table-select-all-matching"]').exists()).toBe(false);
        expect(offered.find('[data-slot="table-select-all-matching"]').exists()).toBe(true);
    });
});

describe("the collapsed status panel", () => {
    it("keeps the region hidden until its toggle opens it", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: inbox() },
        });
        const toggle = wrapper.findAll('[data-slot="table-row-details-toggle"]')[0]!;
        const region = () => wrapper.get(`#${CSS.escape(toggle.attributes("aria-controls")!)}`);

        expect(region().isVisible()).toBe(false);

        await toggle.trigger("click");

        expect(toggle.attributes("aria-expanded")).toBe("true");
        expect(region().isVisible()).toBe(true);
    });
});
