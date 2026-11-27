import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { orielModalKey } from "@/composables/orielModals";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

/**
 * The header region is chrome outside the row model, so the interesting cases are where the row
 * model changes shape or disappears: columns-layout mode, which emits no table element, and an
 * empty table.
 */
function headerTableNode(overrides: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "members",
            heading: "Team members",
            description: "Everyone with access to this workspace.",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "1", name: "Ada Lovelace" }],
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
            ...overrides,
        },
    };
}

const newMember = { type: "action", props: { label: "New member", url: "/members/create" } };

describe("the table header region", () => {
    it("renders nothing at all when the table declared no header", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "table",
                    props: {
                        id: "members",
                        columns: [{ key: "name", label: "Name" }],
                        rows: [{ _key: "1", name: "Ada Lovelace" }],
                        pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
                    },
                } as OrielNode,
            },
        });

        expect(wrapper.find('[data-slot="table-header-region"]').exists()).toBe(false);
    });

    it("renders the heading and description, and the heading is a real heading element", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: headerTableNode() } });

        const heading = wrapper.find('[data-slot="table-heading"]');

        expect(heading.text()).toBe("Team members");
        // v5's root heading level: an h2 under the page's h1 (Lighthouse heading-order).
        expect(heading.element.tagName).toBe("H2");
        expect(wrapper.find('[data-slot="table-description"]').text()).toBe("Everyone with access to this workspace.");
    });

    it("drops the heading one level inside a modal, under the modal's h2 title", () => {
        // v5 gives a table inside an action modal rootHeadingLevel(3).
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: headerTableNode() },
            global: { provide: { [orielModalKey as symbol]: {} } },
        });

        expect(wrapper.get('[data-slot="table-heading"]').element.tagName).toBe("H3");
    });

    it("renders a description with no heading, and a heading with no description", () => {
        const descriptionOnly = mount(OrielNodeRenderer, {
            props: { node: headerTableNode({ heading: undefined }) },
        });

        expect(descriptionOnly.find('[data-slot="table-heading"]').exists()).toBe(false);
        expect(descriptionOnly.find('[data-slot="table-description"]').exists()).toBe(true);

        const headingOnly = mount(OrielNodeRenderer, {
            props: { node: headerTableNode({ description: undefined }) },
        });

        expect(headingOnly.find('[data-slot="table-heading"]').exists()).toBe(true);
        expect(headingOnly.find('[data-slot="table-description"]').exists()).toBe(false);
    });

    it("renders a plain action and an action group side by side", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: headerTableNode({
                    headerActions: [
                        newMember,
                        {
                            type: "action-group",
                            props: { label: "More", translations: { openMenu: "Open menu" } },
                            children: [{ type: "action", props: { label: "Import", url: "/members/import" } }],
                        },
                    ],
                }),
            },
        });

        const actions = wrapper.find('[data-slot="table-header-actions"]');

        expect(actions.text()).toContain("New member");
        expect(actions.text()).toContain("More");
    });

    it("renders a selection-carrying action as one that stays mounted and disabled (ADR-0040 S1)", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: headerTableNode({
                    selectable: true,
                    headerActions: [
                        {
                            type: "action",
                            props: {
                                label: "Archive selected",
                                action: "/members/archive",
                                accessesSelectedRecords: true,
                            },
                        },
                    ],
                    translations: { selectRow: "Select row", selectPage: "Select all on this page" },
                }),
            },
        });

        const trigger = wrapper.find('[data-slot="table-header-actions"] button');

        expect(trigger.text()).toContain("Archive selected");
        expect(trigger.attributes("disabled")).toBeDefined();

        // The positive control: it enables once a row is selected, so the
        // disabled assertion above is about the empty selection rather than
        // about a button that is always dead.
        await wrapper.find('[data-slot="table-select-row"]').trigger("click");

        expect(wrapper.find('[data-slot="table-header-actions"] button').attributes("disabled")).toBeUndefined();
    });

    it("reports the position as adaptive when the wire says nothing, and bottom when it does", () => {
        const adaptive = mount(OrielNodeRenderer, {
            props: { node: headerTableNode({ headerActions: [newMember] }) },
        });

        expect(adaptive.find('[data-slot="table-header-region"]').attributes("data-actions-position")).toBe("adaptive");

        const bottom = mount(OrielNodeRenderer, {
            props: { node: headerTableNode({ headerActions: [newMember], headerActionsPosition: "bottom" }) },
        });

        expect(bottom.find('[data-slot="table-header-region"]').attributes("data-actions-position")).toBe("bottom");
    });

    it("survives columns-layout mode, where no table element is emitted at all", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: headerTableNode({
                    columnsLayout: true,
                    headerActions: [newMember],
                    columns: [{ type: "stack", children: [{ key: "name", label: "Name" }] }],
                }),
            },
        });

        // The mode's own contract first, so this does not silently assert the header on an
        // ordinary table.
        expect(wrapper.find("table").exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-heading"]').text()).toBe("Team members");
        expect(wrapper.find('[data-slot="table-header-actions"]').text()).toContain("New member");
    });

    it("survives a table with no rows, where only the empty state is below it", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: headerTableNode({
                    rows: [],
                    headerActions: [newMember],
                    emptyStateHeading: "No members yet",
                    pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, pageOptions: [10] },
                }),
            },
        });

        expect(wrapper.text()).toContain("No members yet");
        expect(wrapper.find('[data-slot="table-heading"]').text()).toBe("Team members");
        expect(wrapper.find('[data-slot="table-header-actions"]').text()).toContain("New member");
    });

    it("tolerates an unknown position value rather than dropping the region", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: headerTableNode({ headerActions: [newMember], headerActionsPosition: "sideways" }),
            },
        });

        expect(wrapper.find('[data-slot="table-header-region"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-header-actions"]').text()).toContain("New member");
    });
});
