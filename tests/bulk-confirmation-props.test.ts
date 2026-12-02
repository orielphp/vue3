import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { visit: vi.fn() }, usePage: () => ({ props: {} }) }));

import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBulkAction from "@/components/table/OrielBulkAction.vue";
import OrielTableBulkActionsMenu from "@/components/table/OrielTableBulkActionsMenu.vue";
import type { OrielNode } from "@/index";

afterEach(() => {
    document.body.querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"]').forEach((node) => node.remove());
});

// The three components that confirm for a menu or a button hand OrielConfirmDialog the same props
// (R3-03: the hoisted dialogs had drifted apart): modalCancelAction(false) removes the decline
// control in each.
const bulk = (): OrielNode => ({
    type: "bulk-action",
    props: { label: "Delete selected", action: "/users/delete", confirm: true, modal: { heading: "Delete the selected?", cancelAction: false } },
});
const base = { payload: () => ({ mode: "explicit", records: ["7"] }) as never, count: 1 };

const dialogButtons = () => [...document.body.querySelectorAll('[data-slot="alert-dialog-content"] button')].map((button) => button.textContent?.trim());

async function openMenuItem(trigger: string, item: string): Promise<void> {
    (document.body.querySelector(trigger) as HTMLElement).click();
    await flushPromises();
    [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((entry) => entry.textContent?.trim() === item)!.click();
    await flushPromises();
}

describe("a confirmation that hides its cancel button", () => {
    it("draws no Cancel from a lone bulk action", async () => {
        const wrapper = mount(OrielBulkAction, { props: { ...base, node: bulk() }, attachTo: document.body });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        expect(dialogButtons()).not.toContain("Cancel");
    });

    it("draws no Cancel from the bulk actions menu", async () => {
        mount(OrielTableBulkActionsMenu, { props: { ...base, nodes: [bulk()], label: "Bulk actions" }, attachTo: document.body });

        await openMenuItem('[data-slot="table-bulk-actions"]', "Delete selected");

        expect(dialogButtons()).not.toContain("Cancel");
    });

    it("draws no Cancel from an action group, and the control is that it draws one when the action does not hide it", async () => {
        const member = (cancelAction: boolean): OrielNode => ({
            type: "action-group",
            props: { label: "More" },
            children: [{ type: "action", key: "remove", props: { label: "Remove", action: "/remove", confirm: true, modal: { heading: "Sure?", cancelAction } } }],
        });

        mount(OrielActionGroup, { props: { node: member(false) }, attachTo: document.body });
        await openMenuItem("button", "Remove");
        expect(dialogButtons()).not.toContain("Cancel");

        document.body.querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"]').forEach((node) => node.remove());
        mount(OrielActionGroup, { props: { node: member(true) }, attachTo: document.body });
        await openMenuItem("button", "Remove");
        expect(dialogButtons()).toContain("Cancel");
    });
});
