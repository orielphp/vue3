import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const visit = vi.hoisted(() => vi.fn());

vi.mock("@inertiajs/vue3", () => ({ router: { visit } }));

import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBulkAction from "@/components/table/OrielBulkAction.vue";
import OrielTableBulkActionsMenu from "@/components/table/OrielTableBulkActionsMenu.vue";
import type { OrielNode } from "@/index";

// A second press while a visit is in flight sends nothing. The disabled binding is the only
// guard (fire() has no processing check of its own), and these write destructively
// (DeleteBulkAction), so each path presses twice against a visit that has started and not ended.
beforeEach(() => {
    visit.mockReset();
    visit.mockImplementation((_url: string, options: { onStart: () => void }) => {
        options.onStart();
    });
});

afterEach(() => {
    document.body.querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"]').forEach((node) => node.remove());
});

const bulk: OrielNode = { type: "bulk-action", props: { label: "Delete selected", action: "/users/delete" } };
const selection = { payload: () => ({ mode: "explicit", records: ["7"] }) as never, count: 1 };

function menuItems(): HTMLElement[] {
    return [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')];
}

describe("a second press while the visit is in flight", () => {
    it("sends nothing from a lone bulk action", async () => {
        const wrapper = mount(OrielBulkAction, { props: { ...selection, node: bulk }, attachTo: document.body });
        const button = wrapper.get<HTMLButtonElement>('[data-slot="bulk-action"]');

        button.element.click();
        await flushPromises();

        expect(visit).toHaveBeenCalledTimes(1);
        expect(button.element.disabled).toBe(true);

        button.element.click();
        await flushPromises();

        expect(visit).toHaveBeenCalledTimes(1);
        wrapper.unmount();
    });

    it("sends nothing from the bulk menu, whose trigger stays shut", async () => {
        const wrapper = mount(OrielTableBulkActionsMenu, { props: { ...selection, nodes: [bulk], label: "Bulk actions" }, attachTo: document.body });
        const trigger = wrapper.get<HTMLButtonElement>('[data-slot="table-bulk-actions"]');

        await trigger.trigger("click");
        await flushPromises();
        menuItems().find((item) => item.textContent?.trim() === "Delete selected")!.click();
        await flushPromises();

        expect(visit).toHaveBeenCalledTimes(1);
        expect(trigger.element.disabled).toBe(true);

        trigger.element.click();
        await flushPromises();

        expect(menuItems()).toHaveLength(0);
        expect(visit).toHaveBeenCalledTimes(1);
        wrapper.unmount();
    });

    it.each([
        ["icon", {}],
        ["labelled", { label: "More" }],
    ])("sends nothing from an action group with a %s trigger, which stays shut", async (_name, extra) => {
        const node: OrielNode = {
            type: "action-group",
            props: { translations: { openMenu: "Open menu" }, ...extra },
            children: [
                { type: "action", props: { label: "Archive", action: "/archive" } },
                { type: "action", props: { label: "Remove", action: "/remove" } },
            ],
        };
        const wrapper = mount(OrielActionGroup, { attachTo: document.body, props: { node } });
        const trigger = wrapper.get<HTMLButtonElement>("button");

        await trigger.trigger("click");
        await flushPromises();
        menuItems().find((item) => item.textContent?.trim() === "Archive")!.click();
        await flushPromises();

        expect(visit).toHaveBeenCalledTimes(1);
        expect(trigger.element.disabled).toBe(true);

        trigger.element.click();
        await flushPromises();

        expect(menuItems()).toHaveLength(0);
        expect(visit).toHaveBeenCalledTimes(1);
        wrapper.unmount();
    });
});
