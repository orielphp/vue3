import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { visit: vi.fn() } }));

import OrielBulkAction from "@/components/table/OrielBulkAction.vue";
import OrielTableBulkActionsMenu from "@/components/table/OrielTableBulkActionsMenu.vue";
import type { OrielNode } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

afterEach(() => {
    document.body.querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"]').forEach((node) => node.remove());
});

// DeleteBulkAction's shape: modalIcon('trash-2') and the danger colour, its icon colour unset.
const remove: OrielNode = { type: "bulk-action", props: { label: "Delete selected", action: "/users/delete", color: "danger", confirm: true, modal: { heading: "Delete the selected?", icon: "trash-2" } } };
const base = { payload: () => ({ mode: "explicit", records: ["7"] }) as never, count: 1 };

function icon(): Element | null {
    return document.body.querySelector('[data-slot="alert-dialog-content"] [data-slot="modal-icon"]');
}

describe("a bulk confirmation's modal icon (R3-03)", () => {
    it("draws the icon in the action's colour from the bulk actions menu", async () => {
        const wrapper = mount(OrielTableBulkActionsMenu, { props: { ...base, nodes: [remove], label: "Bulk actions" }, attachTo: document.body });

        await wrapper.get('[data-slot="table-bulk-actions"]').trigger("click");
        await flushPromises();
        [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === "Delete selected")!.click();
        await flushPromises();

        expect(icon()).not.toBeNull();
        expect(icon()!.querySelector("svg")?.getAttribute("class")).toContain("lucide-trash");
        expect(icon()!.className).toContain("destructive");
    });

    it("draws the same icon from a lone bulk action, the positive control", async () => {
        const wrapper = mount(OrielBulkAction, { props: { ...base, node: remove }, attachTo: document.body });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        expect(icon()).not.toBeNull();
        expect(icon()!.className).toContain("destructive");
    });
});
