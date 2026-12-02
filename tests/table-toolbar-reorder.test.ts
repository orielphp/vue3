import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn(), visit: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

function table(active: boolean): OrielNode {
    return {
        type: "table",
        props: {
            id: "tasks",
            columns: [{ key: "title", label: "Title" }],
            rows: [{ _key: "1", title: "Task 01" }],
            reorder: { url: "/tasks/reorder", method: "patch", ...(active ? { active: true } : {}) },
            toolbarActions: [
                { type: "action", key: "create", props: { label: "New task", url: "/tasks/create" } },
                { type: "action-group", key: "more", props: { label: "More" }, children: [{ type: "action", key: "export", props: { label: "Export", url: "/tasks/export" } }] },
            ],
            pagination: { page: 1, perPage: 5, total: 1, lastPage: 1 },
        },
    } as OrielNode;
}

const labels = (active: boolean) => mount(OrielNodeRenderer, { props: { node: table(active) } }).get('[data-slot="table-toolbar-actions"]').text();

// v5 draws no toolbar action while reordering (tables/resources/views/index.blade.php, `(! $isReordering) && count($toolbarActions)`).
describe("the toolbar while the reorder mode is on (R3-10)", () => {
    it("draws the plain actions and a group of them when it is off", () => {
        expect(labels(false)).toContain("New task");
        expect(labels(false)).toContain("More");
    });

    it("draws none of them while it is on, and keeps the reorder toggle", () => {
        const text = labels(true);

        expect(text).not.toContain("New task");
        expect(text).not.toContain("More");

        expect(mount(OrielNodeRenderer, { props: { node: table(true) } }).find('[data-slot="table-reorder-toggle"]').exists()).toBe(true);
    });
});
