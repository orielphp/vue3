import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

// OrielTable navigates through router.get; a bulk action fires through
// router.visit. Spy on both without an Inertia app.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "../src";
import { OrielNodeRenderer } from "../src";
import { fireOrielBulkAction } from "../src/composables/orielAction";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

// Each table mounts a portalled bulk-actions menu; unmount between tests so a
// prior test's still-open menu never shadows the next one's portalled items.
enableAutoUnmount(afterEach);

const TRANSLATIONS = {
    selectedCount: ":count selected",
    clearSelection: "Clear selection",
    selectRow: "Select row",
    selectPage: "Select all on this page",
};

function bulkTableNode(overrides: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "users",
            columns: [{ key: "name", label: "Name" }],
            rows: [
                { _key: "1", name: "Ada Lovelace" },
                { _key: "2", name: "Grace Hopper" },
            ],
            toolbarActions: [
                { type: "action", props: { label: "New user", action: "/users" } },
                {
                    type: "bulk-action",
                    props: {
                        label: "Deactivate selected",
                        action: "/users/deactivate",
                        color: "danger",
                        confirm: true,
                        modal: {
                            heading: "Deactivate?",
                            description: "Deactivate :count users?",
                            submitLabel: "Deactivate",
                            cancelLabel: "Keep",
                        },
                    },
                },
            ],
            pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, perPageOptions: [10, 25, 50] },
            translations: TRANSLATIONS,
            ...overrides,
        },
    } as OrielNode;
}

function renderBulkTable(overrides: Record<string, unknown> = {}) {
    return mount(OrielNodeRenderer, { attachTo: document.body, props: { node: bulkTableNode(overrides) } });
}

// The bulk actions live behind a portalled "Bulk actions" dropdown (ADR-0020),
// so opening it and reading its items mirrors the OrielActionGroup suite.
async function openBulkMenu(wrapper: ReturnType<typeof renderBulkTable>): Promise<void> {
    await wrapper.find('[data-slot="table-bulk-actions"]').trigger("click");
    await flushPromises();
}

function bulkMenuItem(label: string): HTMLElement {
    const items = Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]'));
    const found = items.find((item) => item.textContent?.trim() === label);

    if (found === undefined) {
        throw new Error(`No bulk menu item labelled "${label}".`);
    }

    return found;
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/users");
});

afterEach(() => {
    document.body
        .querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"]')
        .forEach((node) => node.remove());
});

describe("OrielTable bulk actions", () => {
    it("injects a selection checkbox column with a header select-all and one checkbox per row", () => {
        const wrapper = renderBulkTable();

        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(2);
    });

    it("keeps the plain action visible and the bulk affordances hidden with no selection", () => {
        const wrapper = renderBulkTable();

        expect(wrapper.text()).toContain("New user");
        expect(wrapper.find('[data-slot="table-bulk-actions"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-selection-count"]').exists()).toBe(false);
    });

    it("reveals the count banner and the bulk-actions trigger once a row is selected", async () => {
        const wrapper = renderBulkTable();

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("1 selected");
        expect(wrapper.find('[data-slot="table-bulk-actions"]').exists()).toBe(true);
    });

    it("selects and clears the whole page from the header checkbox", async () => {
        const wrapper = renderBulkTable();
        const header = wrapper.find('[data-slot="table-select-page"]');

        await header.trigger("click");
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("2 selected");

        await header.trigger("click");
        expect(wrapper.find('[data-slot="table-selection-count"]').exists()).toBe(false);
    });

    it("shows an indeterminate header when some but not all rows are selected", async () => {
        const wrapper = renderBulkTable();

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        expect(wrapper.find('[data-slot="table-select-page"]').attributes("data-state")).toBe("indeterminate");
    });

    it("clears the selection when the search term changes", async () => {
        const wrapper = renderBulkTable({ search: { enabled: true } });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("1 selected");

        await wrapper.setProps({ node: bulkTableNode({ search: { enabled: true, value: "ada" } }) });
        await nextTick();

        expect(wrapper.find('[data-slot="table-selection-count"]').exists()).toBe(false);
    });

    it("persists the selection across a page change that preserves state", async () => {
        const wrapper = renderBulkTable();

        await wrapper.find('[data-slot="table-select-page"]').trigger("click");
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("2 selected");

        // A preserveState page change: same component, new rows, unchanged
        // search and filters. The selection survives (ADR-0019 D2).
        await wrapper.setProps({
            node: bulkTableNode({ rows: [{ _key: "3", name: "Katherine Johnson" }, { _key: "4", name: "Dorothy Vaughan" }] }),
        });
        await nextTick();

        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("2 selected");
        // The header reflects only the current page, whose rows are unselected.
        expect(wrapper.find('[data-slot="table-select-page"]').attributes("data-state")).not.toBe("checked");
    });

    it("opens a hoisted confirm dialog for a confirming bulk action without firing", async () => {
        const wrapper = renderBulkTable();

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await openBulkMenu(wrapper);
        bulkMenuItem("Deactivate selected").click();
        await flushPromises();

        expect(hoisted.visit).not.toHaveBeenCalled();
        const dialog = document.body.querySelector('[data-slot="alert-dialog-content"]');
        expect(dialog).not.toBeNull();
        // The :count token is interpolated with the live selection count (ADR-0019 D6).
        expect(dialog?.textContent).toContain("Deactivate 1 users?");
    });

    it("fires a confirming bulk action with the selection body after the dialog is confirmed", async () => {
        const wrapper = renderBulkTable();

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await openBulkMenu(wrapper);
        bulkMenuItem("Deactivate selected").click();
        await flushPromises();

        (document.body.querySelector('[data-slot="alert-dialog-action"]') as HTMLElement).click();
        await flushPromises();

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/deactivate",
            expect.objectContaining({ data: { records: ["1"], mode: "explicit" } }),
        );
    });

    it("fires a non-confirming bulk action with the selection body from the menu", async () => {
        const wrapper = renderBulkTable({
            toolbarActions: [{ type: "bulk-action", props: { label: "Export selected", action: "/users/export" } }],
        });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await openBulkMenu(wrapper);
        bulkMenuItem("Export selected").click();
        await flushPromises();

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/export",
            expect.objectContaining({ data: { records: ["1"], mode: "explicit" } }),
        );
    });

    it("tolerates an unsupported toolbar node type by skipping it with a dev warning", () => {
        const wrapper = renderBulkTable({ toolbarActions: [{ type: "mystery-action", props: { label: "Mystery" } }] });

        expect(wrapper.text()).not.toContain("Mystery");
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining("unsupported toolbar action node type"));
        spies.warn.mockClear();
    });

    // Grouped bulk actions (ADR-0015 section mapping applied to the bulk menu):
    // a toolbar ActionGroup of bulk actions renders as a labelled section, and
    // the selection chrome appears even when no flat bulk action exists.
    const groupedToolbar = [
        {
            type: "action-group",
            props: { label: "More" },
            children: [{ type: "bulk-action", props: { label: "Archive selected", action: "/users/archive" } }],
        },
    ];

    it("reveals the selection chrome when the only toolbar action is a group of bulk actions", async () => {
        const wrapper = renderBulkTable({ toolbarActions: groupedToolbar });

        // The checkbox column is injected though no flat bulk-action exists.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
        expect(spies.warn).not.toHaveBeenCalled();

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        expect(wrapper.find('[data-slot="table-bulk-actions"]').exists()).toBe(true);
    });

    it("renders a grouped bulk action as a labelled section and fires the grouped item", async () => {
        const wrapper = renderBulkTable({ toolbarActions: groupedToolbar });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await openBulkMenu(wrapper);

        const heading = Array.from(
            document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-label"]'),
        ).find((node) => node.textContent?.trim() === "More");
        expect(heading).not.toBeUndefined();

        bulkMenuItem("Archive selected").click();
        await flushPromises();

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/archive",
            expect.objectContaining({ data: { records: ["1"], mode: "explicit" } }),
        );
    });
});

describe("fireOrielBulkAction", () => {
    beforeEach(() => {
        hoisted.visit.mockReset();
    });

    it("posts the selected keys and the explicit mode, preserving state", () => {
        const processing = ref(false);

        fireOrielBulkAction({ action: "/users/deactivate" }, ["1", "2"], processing);

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/deactivate",
            expect.objectContaining({
                method: "post",
                data: { records: ["1", "2"], mode: "explicit" },
                preserveState: true,
                preserveScroll: true,
            }),
        );
    });

    it("does nothing when the action has no route", () => {
        const processing = ref(false);

        fireOrielBulkAction({}, ["1"], processing);

        expect(hoisted.visit).not.toHaveBeenCalled();
    });
});
