import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

/**
 * ADR-0026 D4 at the renderer: the survivors the server computed arrive on the
 * table's own node and REPLACE the client's selection.
 *
 * The failure mode this closes is a phantom key, so the interesting assertions
 * are about what the client no longer holds. Each of them ships beside a
 * positive control, because "the key is gone" passes just as happily on a
 * selection that was never applied at all.
 */
const TRANSLATIONS = {
    selectedCount: ":count selected",
    clearSelection: "Clear selection",
    selectRow: "Select row",
    selectPage: "Select all on this page",
    selectAllMatching: "Select all :total",
    allSelected: "All :total selected",
    bulkActions: "Bulk actions",
};

const bulkAction = {
    type: "bulk-action",
    props: { label: "Deactivate selected", action: "/users/deactivate" },
};

function tableNode(overrides: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "users",
            columns: [{ key: "name", label: "Name" }],
            toolbarActions: [bulkAction],
            rows: [
                { _key: "1", name: "Ada Lovelace" },
                { _key: "2", name: "Grace Hopper" },
                { _key: "3", name: "Alan Turing" },
            ],
            pagination: { page: 1, perPage: 10, total: 3, lastPage: 1, perPageOptions: [10, 25, 50] },
            translations: TRANSLATIONS,
            ...overrides,
        },
    };
}

function mountTable(node: OrielNode) {
    return mount(OrielNodeRenderer, { props: { node } });
}

const bannerText = (wrapper: ReturnType<typeof mountTable>) =>
    wrapper.find('[data-slot="table-selection-count"]').exists()
        ? wrapper.find('[data-slot="table-selection-count"]').text()
        : "";

const checkedRows = (wrapper: ReturnType<typeof mountTable>) =>
    wrapper.findAll('[data-slot="table-select-row"][data-state="checked"]').length;

describe("the survivors arriving", () => {
    it("adopts an explicit survivor set on the first render that carries one", async () => {
        const wrapper = mountTable(
            tableNode({ reconciledSelection: { mode: "explicit", records: ["1", "3"] } }),
        );

        await nextTick();

        expect(checkedRows(wrapper)).toBe(2);
        expect(bannerText(wrapper)).toContain("2 selected");
    });

    it("REPLACES rather than merges, so a key the server dropped cannot survive", async () => {
        const wrapper = mountTable(tableNode());

        // The reader selects every row, then the action deletes one of them.
        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await wrapper.findAll('[data-slot="table-select-row"]')[1]!.trigger("click");
        await wrapper.findAll('[data-slot="table-select-row"]')[2]!.trigger("click");

        expect(bannerText(wrapper)).toContain("3 selected");

        await wrapper.setProps({
            node: tableNode({ reconciledSelection: { mode: "explicit", records: ["1", "3"] } }),
        });
        await nextTick();

        // A merge would leave three. The count is the visible number the reader
        // reads, which is the property the defect was reported against.
        expect(bannerText(wrapper)).toContain("2 selected");
        expect(checkedRows(wrapper)).toBe(2);
    });

    it("clears the selection outright when the survivor set is EMPTY", async () => {
        const wrapper = mountTable(tableNode());

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        expect(bannerText(wrapper)).toContain("1 selected");

        await wrapper.setProps({
            node: tableNode({ reconciledSelection: { mode: "explicit", records: [] } }),
        });
        await nextTick();

        // The banner is gone entirely, which is what an empty selection looks
        // like. Present-and-empty has to be distinguishable from absent, and
        // this is the case that proves it is.
        expect(wrapper.find('[data-slot="table-selection"]').exists()).toBe(false);
        expect(checkedRows(wrapper)).toBe(0);
    });

    it("changes nothing when no survivors arrive, which is every ordinary render", async () => {
        const wrapper = mountTable(tableNode());

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await wrapper.findAll('[data-slot="table-select-row"]')[1]!.trigger("click");

        expect(bannerText(wrapper)).toContain("2 selected");

        // A re-render with no reconciliation: sorting, paginating, or the
        // response to an action whose handler declared
        // deselectRecordsAfterCompletion and therefore never reconciled.
        await wrapper.setProps({ node: tableNode() });
        await nextTick();

        expect(bannerText(wrapper)).toContain("2 selected");
        expect(checkedRows(wrapper)).toBe(2);
    });

    it("carries the MODE back, so an all-mode selection stays all-mode with a pruned exclude list", async () => {
        // A total larger than the page, so the cross-page offer exists at all.
        const paged = { pagination: { page: 1, perPage: 3, total: 9, lastPage: 3, perPageOptions: [3] } };
        const wrapper = mountTable(tableNode(paged));

        await wrapper.find('[data-slot="table-select-page"]').trigger("click");
        await wrapper.find('[data-slot="table-select-all-matching"]').trigger("click");

        expect(bannerText(wrapper)).toContain("All 9 selected");

        await wrapper.setProps({
            node: tableNode({ ...paged, reconciledSelection: { mode: "all", deselected: ["2"] } }),
        });
        await nextTick();

        // Still all mode (the banner reports total minus the exclude list), not
        // an explicit set of one, which is what writing only the list would
        // have produced.
        expect(bannerText(wrapper)).toContain("8 selected");
        expect(checkedRows(wrapper)).toBe(2);
    });

    it("moves an explicit client back to all mode when the server says all", async () => {
        const wrapper = mountTable(tableNode());

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        await wrapper.setProps({
            node: tableNode({ reconciledSelection: { mode: "all", deselected: [] } }),
        });
        await nextTick();

        expect(bannerText(wrapper)).toContain("All 3 selected");
    });

    it("ignores a payload whose mode it does not know, rather than guessing (ADR-0002 tolerance)", async () => {
        const wrapper = mountTable(tableNode());

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        await wrapper.setProps({
            node: tableNode({ reconciledSelection: { mode: "sideways", records: ["1", "2", "3"] } }),
        });
        await nextTick();

        expect(bannerText(wrapper)).toContain("1 selected");
    });

    it("reconciles a table that lives inside a region, addressed by its own identity", async () => {
        // ADR-0037 plus ADR-0039: a relation manager's table is namespaced and
        // reloads through its region, and the survivors ride the table node, so
        // they arrive with the region's payload and need no channel of their
        // own. Two tables on one page must not read each other's.
        const page: OrielNode = {
            type: "stack",
            children: [
                tableNode({ id: "users", queryStringIdentifier: "users" }),
                tableNode({ id: "tasks", queryStringIdentifier: "tasks" }),
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node: page } });

        await wrapper.setProps({
            node: {
                type: "stack",
                children: [
                    tableNode({ id: "users", queryStringIdentifier: "users" }),
                    tableNode({
                        id: "tasks",
                        queryStringIdentifier: "tasks",
                        reconciledSelection: { mode: "explicit", records: ["2"] },
                    }),
                ],
            },
        });
        await nextTick();

        const banners = wrapper.findAll('[data-slot="table-selection-count"]');

        expect(banners).toHaveLength(1);
        expect(banners[0]!.text()).toContain("1 selected");
    });
});
