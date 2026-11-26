import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { Select } from "@/components/ui/select";
import OrielTableGroupControl from "@/components/table/OrielTableGroupControl.vue";
import { installConsoleGuard } from "./console-guard";

// Lower homes for properties the playground's OrielTableGroupingTest browser file proved in Chromium.

installConsoleGuard();

const GROUP_OPTIONS = [
    { value: "status", label: "Status" },
    { value: "owner.name", label: "Owner" },
];

const ROWS = [
    { _key: "1", name: "Wire protocol v2" },
    { _key: "2", name: "Fixture sweep" },
    { _key: "3", name: "Protocol notes" },
    { _key: "4", name: "Renderer audit" },
    { _key: "5", name: "Docs pass" },
];

const GROUPED = {
    group: { key: "status", direction: "asc", collapsible: true },
    groups: [
        { key: "active", title: "Status: active", count: 3 },
        { key: "planned", title: "Status: planned", count: 2 },
    ],
};

function mountTable(props: Record<string, unknown> = {}) {
    return mount(OrielNodeRenderer, {
        props: {
            node: {
                type: "table",
                props: {
                    id: "projects",
                    columns: [{ key: "name", label: "Name" }],
                    rows: ROWS,
                    groupOptions: GROUP_OPTIONS,
                    pagination: {
                        page: 2,
                        perPage: 5,
                        total: 12,
                        lastPage: 3,
                        pageOptions: [5, 10],
                    },
                    ...props,
                },
            } as OrielNode,
        },
    });
}

function groupSelects(wrapper: ReturnType<typeof mountTable>) {
    return wrapper.getComponent(OrielTableGroupControl).findAllComponents(Select);
}

function lastVisitUrl(): string {
    const calls = hoisted.get.mock.calls;

    return decodeURIComponent(calls[calls.length - 1]![0] as string);
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/oriel-projects?sort=-name&page=2&per_page=5");
});

describe("the group control", () => {
    it("draws the group select alone while ungrouped, and the direction beside it once grouped", () => {
        const ungrouped = mountTable();

        expect(ungrouped.find('[data-slot="table-group-control"]').exists()).toBe(true);
        expect(ungrouped.find('[data-slot="table-group-key"]').exists()).toBe(true);
        expect(ungrouped.find('[data-slot="table-group-direction"]').exists()).toBe(false);
        expect(ungrouped.find('[data-slot="table-group-header"]').exists()).toBe(false);

        expect(mountTable(GROUPED).findAll('[data-slot="table-group-direction"]')).toHaveLength(1);
    });

    it("writes the group in sort's dialect and resets the page, keeping sort and page size", () => {
        const wrapper = mountTable();

        groupSelects(wrapper)[0]!.vm.$emit("update:modelValue", "status");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        const url = lastVisitUrl();
        expect(url).toContain("group=status");
        expect(url).toContain("page=1");
        expect(url).toContain("sort=-name");
        expect(url).toContain("per_page=5");
    });

    it("writes the leading minus for a descending group", () => {
        const wrapper = mountTable(GROUPED);

        groupSelects(wrapper)[1]!.vm.$emit("update:modelValue", "desc");

        expect(lastVisitUrl()).toContain("group=-status");
    });

    it("draws no group control while the table is reordering", () => {
        expect(
            mountTable({ reorder: { active: true, endpoint: "/tasks/reorder" } })
                .find('[data-slot="table-group-control"]')
                .exists(),
        ).toBe(false);
        // Positive control: the same options draw it when not reordering.
        expect(
            mountTable({ reorder: { active: false, endpoint: "/tasks/reorder" } })
                .find('[data-slot="table-group-control"]')
                .exists(),
        ).toBe(true);
    });
});

describe("folding a group", () => {
    it("removes only that group's rows, flips aria-expanded and makes no request", async () => {
        const wrapper = mountTable(GROUPED);
        const recordRows = () => wrapper.findAll('tbody tr[data-slot="table-row"]').length;

        expect(recordRows()).toBe(5);
        const toggle = wrapper.findAll('[data-slot="table-group-toggle"]')[0]!;
        expect(toggle.attributes("aria-expanded")).toBe("true");

        await toggle.trigger("click");

        expect(wrapper.findAll('[data-slot="table-group-toggle"]')[0]!.attributes("aria-expanded")).toBe("false");
        expect(recordRows()).toBe(2);
        expect(hoisted.get).not.toHaveBeenCalled();
        expect(window.location.search).not.toContain("collapse");
    });
});

describe("a run carried over from the previous page", () => {
    it("says so on its header only, and not on the new group after it", () => {
        const wrapper = mountTable({
            group: { key: "status", direction: "asc" },
            groups: [
                { key: "active", title: "Status: active", count: 3, continued: true },
                { key: "planned", title: "Status: planned", count: 2 },
            ],
        });

        expect(wrapper.findAll('[data-slot="table-group-heading"]').map((heading) => heading.text())).toEqual([
            "Status: active (continued)",
            "Status: planned",
        ]);
        expect(wrapper.findAll("[data-oriel-group-continued]")).toHaveLength(1);
    });
});
