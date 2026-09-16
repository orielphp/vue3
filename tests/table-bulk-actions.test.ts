import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

// OrielTable navigates through router.get; a bulk action fires through
// router.visit. Spy on both without an Inertia app.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { fireOrielBulkAction } from "@/composables/orielAction";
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
    selectAllMatching: "Select all :total",
    allSelected: "All :total selected",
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
            pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10, 25, 50] },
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

    // ADR-0050 D3, BREAKING: the grouped bulk action used to sit under a
    // DropdownMenuLabel heading in the same menu. It is now behind a submenu
    // trigger, and the item is only reachable once that submenu opens, which is
    // what this asserts before firing it.
    it("renders a grouped bulk action as a submenu and fires the item inside it", async () => {
        const wrapper = renderBulkTable({ toolbarActions: groupedToolbar });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await openBulkMenu(wrapper);

        expect(document.body.querySelector('[data-slot="dropdown-menu-label"]')).toBeNull();

        const trigger = document.body.querySelector<HTMLElement>('[data-slot="dropdown-menu-sub-trigger"]')!;
        expect(trigger.textContent?.trim()).toBe("More");

        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        await flushPromises();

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
        window.history.replaceState({}, "", "/users");
    });

    it("posts the explicit records and mode, preserving state", () => {
        const processing = ref(false);

        fireOrielBulkAction({ action: "/users/deactivate" }, { mode: "explicit", records: ["1", "2"] }, processing);

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/deactivate",
            expect.objectContaining({
                method: "post",
                data: { mode: "explicit", records: ["1", "2"] },
                preserveState: true,
                preserveScroll: true,
            }),
        );
    });

    it("posts the exclude list for all mode and rides the current query string (ADR-0022 D1)", () => {
        window.history.replaceState({}, "", "/users?search=ada&sort=-created_at&page=2");
        const processing = ref(false);

        fireOrielBulkAction({ action: "/users/deactivate" }, { mode: "all", deselected: ["3"] }, processing);

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/deactivate?search=ada&sort=-created_at&page=2",
            expect.objectContaining({
                method: "post",
                data: { mode: "all", deselected: ["3"] },
            }),
        );
    });

    it("does nothing when the action has no route", () => {
        const processing = ref(false);

        fireOrielBulkAction({}, { mode: "explicit", records: ["1"] }, processing);

        expect(hoisted.visit).not.toHaveBeenCalled();
    });

    // THE TRUTH ASSERTION for the toolbar-state repair. An endpoint that already
    // carries the table's state is the shape ADR-0080 shipped as a workaround
    // (oriel-playground ProjectResource::bulkUrl()), and concatenating the page's
    // own query string onto it wrote a SECOND "?" into the middle of a value.
    // With one state parameter there is no later pair to overwrite the damage,
    // so `filter[trashed][value]` arrived as the string
    // "only?filter[trashed][value]=only", failed every whitelist in the filter
    // dialect, fell back to the default reading, and the action reported success
    // on nought of nought. Asserting the REQUEST rather than the DOM, per rule 9.
    it("leaves the state intact when the endpoint already carries it (the ADR-0080 workaround shape)", () => {
        window.history.replaceState({}, "", "/projects?filter%5Btrashed%5D%5Bvalue%5D=only");
        const processing = ref(false);

        fireOrielBulkAction(
            { action: "/projects/bulk-restore?filter%5Btrashed%5D%5Bvalue%5D=only" },
            { mode: "explicit", records: ["1"] },
            processing,
        );

        const posted = new URL(hoisted.visit.mock.calls[0]![0] as string, "http://localhost");

        expect(posted.searchParams.get("filter[trashed][value]")).toBe("only");
        expect(posted.searchParams.getAll("filter[trashed][value]")).toEqual(["only"]);
    });

    // The positive control the assertion above needs: with the endpoint bare, the
    // same single parameter still has to REACH the server, so the test cannot
    // pass by dropping state rather than by merging it.
    it("still carries a single state parameter onto a bare endpoint", () => {
        window.history.replaceState({}, "", "/projects?filter%5Btrashed%5D%5Bvalue%5D=only");
        const processing = ref(false);

        fireOrielBulkAction({ action: "/projects/bulk-restore" }, { mode: "explicit", records: ["1"] }, processing);

        const posted = new URL(hoisted.visit.mock.calls[0]![0] as string, "http://localhost");

        expect(posted.searchParams.get("filter[trashed][value]")).toBe("only");
    });

    // A multiple() filter writes REPEATED bracketed parameters
    // (orielTableState.ts:527), so a merge that asks "does the url have this key
    // already" inside the loop keeps the first value and silently drops the rest,
    // which is a narrower selection reported as the reader's own.
    it("carries every value of a repeated multi-value filter parameter", () => {
        window.history.replaceState({}, "", "/projects?filter%5Bstatus%5D%5Bvalue%5D%5B%5D=a&filter%5Bstatus%5D%5Bvalue%5D%5B%5D=b");
        const processing = ref(false);

        fireOrielBulkAction({ action: "/projects/bulk-archive" }, { mode: "explicit", records: ["1"] }, processing);

        const posted = new URL(hoisted.visit.mock.calls[0]![0] as string, "http://localhost");

        expect(posted.searchParams.getAll("filter[status][value][]")).toEqual(["a", "b"]);
    });

    // The endpoint's own parameter is the author's and wins over an inherited one
    // of the same name, which is the rule resolveBulkPrefillUrl already states.
    it("lets the endpoint's own parameter win over the page's", () => {
        window.history.replaceState({}, "", "/projects?sort=-created_at");
        const processing = ref(false);

        fireOrielBulkAction({ action: "/projects/bulk-archive?sort=name" }, { mode: "explicit", records: ["1"] }, processing);

        const posted = new URL(hoisted.visit.mock.calls[0]![0] as string, "http://localhost");

        expect(posted.searchParams.getAll("sort")).toEqual(["name"]);
    });
});

describe("OrielTable select all matching", () => {
    const MANY_PAGINATION = { page: 1, perPage: 10, total: 50, lastPage: 5, pageOptions: [10, 25, 50] };

    // A table whose grand total exceeds the loaded page, so the offer is real.
    function manyTable(overrides: Record<string, unknown> = {}) {
        return renderBulkTable({ pagination: MANY_PAGINATION, ...overrides });
    }

    async function enterAllMode(wrapper: ReturnType<typeof renderBulkTable>): Promise<void> {
        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await wrapper.find('[data-slot="table-select-all-matching"]').trigger("click");
        await nextTick();
    }

    it("offers 'Select all :total' once a row is selected and the total exceeds the selection", async () => {
        const wrapper = manyTable();

        expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(false);

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        const offer = wrapper.find('[data-slot="table-select-all-matching"]');
        expect(offer.exists()).toBe(true);
        expect(offer.text()).toBe("Select all 50");
    });

    it("enters all mode with the all-selected banner and a clear-selection control that keeps one wording in both modes", async () => {
        const wrapper = manyTable();

        await enterAllMode(wrapper);

        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("All 50 selected");
        // The clear control reads "Clear selection" in all mode too, not a
        // mode-specific "Deselect all" (maintainer preference, one wording).
        expect(wrapper.find('[data-slot="table-clear-selection"]').text()).toBe("Clear selection");
        // Everything is selected, so the offer is gone and every row reads checked.
        expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-select-page"]').attributes("data-state")).toBe("checked");
    });

    it("keeps all mode and decrements the count when a row is unticked (except-list)", async () => {
        const wrapper = manyTable();

        await enterAllMode(wrapper);
        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await nextTick();

        // Still all mode (an exclude list), 50 - 1 = 49, and the offer returns.
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("49 selected");
        expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-select-page"]').attributes("data-state")).toBe("indeterminate");
    });

    it("the clear control exits all mode to an empty explicit selection", async () => {
        const wrapper = manyTable();

        await enterAllMode(wrapper);
        await wrapper.find('[data-slot="table-clear-selection"]').trigger("click");
        await nextTick();

        expect(wrapper.find('[data-slot="table-selection"]').exists()).toBe(false);
    });

    it("posts mode all with the exclude list and interpolates the effective count in the confirm", async () => {
        const wrapper = manyTable();

        await enterAllMode(wrapper);
        // Exclude row 2, so the exclude list is observable and the count is 49.
        await wrapper.findAll('[data-slot="table-select-row"]')[1]!.trigger("click");
        await nextTick();

        await openBulkMenu(wrapper);
        bulkMenuItem("Deactivate selected").click();
        await flushPromises();

        expect(document.body.querySelector('[data-slot="alert-dialog-content"]')?.textContent).toContain(
            "Deactivate 49 users?",
        );

        (document.body.querySelector('[data-slot="alert-dialog-action"]') as HTMLElement).click();
        await flushPromises();

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/deactivate",
            expect.objectContaining({ data: { mode: "all", deselected: ["2"] } }),
        );
    });

    it("clears all mode when the search term changes", async () => {
        const wrapper = manyTable({ search: { enabled: true } });

        await enterAllMode(wrapper);
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("All 50 selected");

        await wrapper.setProps({
            node: bulkTableNode({ pagination: MANY_PAGINATION, search: { enabled: true, value: "ada" } }),
        });
        await nextTick();

        expect(wrapper.find('[data-slot="table-selection"]').exists()).toBe(false);
    });

    it("keeps all mode across a preserveState page change with new-page rows checked", async () => {
        const wrapper = manyTable();

        await enterAllMode(wrapper);
        await wrapper.findAll('[data-slot="table-select-row"]')[1]!.trigger("click"); // exclude row 2
        await nextTick();

        await wrapper.setProps({
            node: bulkTableNode({
                pagination: { ...MANY_PAGINATION, page: 2 },
                rows: [
                    { _key: "11", name: "Katherine Johnson" },
                    { _key: "12", name: "Dorothy Vaughan" },
                ],
            }),
        });
        await nextTick();

        // Still all mode; effective count unchanged (50 - 1 excluded), and the new
        // page's rows, not in the exclude set, render checked.
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("49 selected");
        expect(wrapper.find('[data-slot="table-select-page"]').attributes("data-state")).toBe("checked");
    });
});
