import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: hoisted.get, visit: hoisted.visit },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

// Lower homes for properties the playground's OrielTaskReorderTest browser file proved in Chromium.

installConsoleGuard();

function tasksNode(active: boolean): OrielNode {
    return {
        type: "table",
        props: {
            id: "tasks",
            queryStringIdentifier: "tasks",
            columns: [{ key: "title", label: "Title", sortable: true }],
            rows: [
                { _key: "1", title: "Task 01" },
                { _key: "2", title: "Task 02" },
            ],
            reorder: {
                url: "/tasks/reorder",
                method: "patch",
                icon: "chevrons-up-down",
                activeIcon: "circle-check",
                ...(active ? { active: true } : {}),
            },
            toolbarActions: [
                {
                    type: "bulk-action",
                    props: {
                        label: "Delete selected",
                        action: "/tasks/bulk-destroy",
                    },
                },
            ],
            pagination: {
                page: 1,
                perPage: 5,
                total: 2,
                lastPage: 1,
                pageOptions: [5],
            },
            translations: {
                reorderRecords: "Rearrange tasks",
                reorderRecordsDone: "Save this order",
            },
        },
    } as OrielNode;
}

function mountTasks(active: boolean) {
    return mount(OrielNodeRenderer, { props: { node: tasksNode(active) } });
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/oriel-projects/1/edit");
});

describe("the reorder toggle", () => {
    it("switches the mode on through the table's own namespaced parameter", async () => {
        const wrapper = mountTasks(false);

        await wrapper.get('[data-slot="table-reorder-toggle"]').trigger("click");

        expect(decodeURIComponent(hoisted.get.mock.calls[0]![0] as string)).toContain("tasks[reordering]=1");
    });

    it("swaps label, icon and pressed state together once the mode is on", () => {
        const idle = mountTasks(false).get('[data-slot="table-reorder-toggle"]');
        const active = mountTasks(true).get('[data-slot="table-reorder-toggle"]');

        expect([idle.text(), idle.attributes("aria-pressed"), idle.find(".lucide-chevrons-up-down").exists()]).toEqual(["Rearrange tasks", "false", true]);
        expect([active.text(), active.attributes("aria-pressed"), active.find(".lucide-circle-check").exists()]).toEqual(["Save this order", "true", true]);
    });
});

describe("reorder mode", () => {
    it("displaces the checkbox, the bulk menu and the sort control with one handle per row", async () => {
        const idle = mountTasks(false);
        await idle.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        // Positive control: the same table off the mode draws all three.
        expect(idle.findAll('[data-slot="table-select-row"]')).toHaveLength(2);
        expect(idle.find('[data-slot="table-bulk-actions"]').exists()).toBe(true);
        expect(idle.find('[data-slot="table-sort-column"]').exists()).toBe(true);
        expect(idle.find('[data-slot="table-reorder-handle"]').exists()).toBe(false);

        // The same table, its row still selected, switched into the mode: the selection survives the
        // toggle, so the bulk menu's absence is the mode and not an empty selection.
        await idle.setProps({ node: tasksNode(true) });
        expect(idle.find('[data-slot="table-reorder-handle"]').exists()).toBe(true);
        expect(idle.find('[data-slot="table-bulk-actions"]').exists()).toBe(false);

        const active = mountTasks(true);

        expect(active.find('[data-slot="table-select-row"]').exists()).toBe(false);
        expect(active.find('[data-slot="table-bulk-actions"]').exists()).toBe(false);
        expect(active.find('[data-slot="table-sort-column"]').exists()).toBe(false);
        expect(active.findAll('[data-slot="table-reorder-handle"]')).toHaveLength(2);
    });
});
