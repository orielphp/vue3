import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

/**
 * ADR-0036 amendment 2026-07-29 at the renderer: `tableColumns` switches the
 * PRESENTATION of an already-expanded repeatable and nothing else.
 *
 * The rows arrive through the default slot as ordinary `stack` nodes, so the
 * grid is applied to them rather than around them, and each cell keeps the
 * `<dt>` label the entry frame draws. v5 removes that label at its wide
 * breakpoint and leans on a real `<th scope="col">`; these rows are divs, so a
 * removed label would leave every cell unnamed, and it goes visually hidden
 * instead. The heading row is aria-hidden for the same reason: it is the visual
 * naming, and the cells carry the programmatic one.
 */
function repeatableNode(props: Record<string, unknown>, items: string[][]): OrielNode {
    return {
        type: "repeatable-entry",
        props: { label: "Steps", ...props },
        children: items.map((cells) => ({
            type: "stack",
            children: cells.map((value, index) => ({
                type: "text-entry",
                props: { label: index === 0 ? "Step" : "Status", value: value === "" ? null : value, placeholder: "Not set" },
            })),
        })),
    };
}

const TWO_COLUMNS = [{ label: "Step" }, { label: "Status" }];

describe("the repeatable table presentation", () => {
    it("renders the stacked list when no columns are declared", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: repeatableNode({}, [["Draft", "Done"]]) },
        });

        expect(wrapper.find('[data-slot="repeatable-entry-table"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="repeatable-entry-items"]').exists()).toBe(true);
    });

    it("draws one heading per column, and one row per item", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: repeatableNode({ tableColumns: TWO_COLUMNS }, [
                    ["Draft the brief", "Done"],
                    ["Review", "In progress"],
                ]),
            },
        });

        const headings = wrapper.findAll('[data-slot="repeatable-entry-table-heading"]');

        expect(headings.map((heading) => heading.text())).toEqual(["Step", "Status"]);
        expect(wrapper.find('[data-slot="repeatable-entry-table"]').findAll('[data-slot="stack"]')).toHaveLength(2);
    });

    it("keeps a cell for a value the item does not have, rather than shifting the row", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: repeatableNode({ tableColumns: TWO_COLUMNS }, [
                    ["Draft the brief", "Done"],
                    ["Review", ""],
                ]),
            },
        });

        const rows = wrapper.find('[data-slot="repeatable-entry-table"]').findAll('[data-slot="stack"]');

        expect(rows[1]!.findAll('[data-slot="entry"]')).toHaveLength(2);
        expect(rows[1]!.find('[data-slot="entry-placeholder"]').text()).toBe("Not set");
    });

    it("keeps every cell's own label in the DOM as its accessible name", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: repeatableNode({ tableColumns: TWO_COLUMNS }, [["Draft", "Done"]]) },
        });

        const labels = wrapper.find('[data-slot="repeatable-entry-table"]').findAll('[data-slot="entry-label"]');

        expect(labels.map((label) => label.text())).toEqual(["Step", "Status"]);
    });

    it("hides the heading row from assistive technology, since the cells are already named", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: repeatableNode({ tableColumns: TWO_COLUMNS }, [["Draft", "Done"]]) },
        });

        expect(wrapper.find('[data-slot="repeatable-entry-table-head"]').attributes("aria-hidden")).toBe("true");
    });

    it("declares one grid track per column, using a declared width where there is one", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: repeatableNode(
                    { tableColumns: [{ label: "Step" }, { label: "Status", width: "8rem" }] },
                    [["Draft", "Done"]],
                ),
            },
        });

        const table = wrapper.find('[data-slot="repeatable-entry-table"]');

        expect(table.attributes("style")).toContain("--oriel-repeatable-columns: minmax(0, 1fr) 8rem");
    });

    it("keeps a hidden heading label in the DOM, visually suppressed", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: repeatableNode(
                    { tableColumns: [{ label: "Step" }, { label: "Status", hiddenHeaderLabel: true }] },
                    [["Draft", "Done"]],
                ),
            },
        });

        const headings = wrapper.findAll('[data-slot="repeatable-entry-table-heading"]');

        expect(headings[1]!.text()).toBe("Status");
        expect(headings[1]!.find("span").classes()).toContain("sr-only");
    });

    it("aligns the HEADING from the column, which is the only thing v5 aligns from it", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: repeatableNode(
                    { tableColumns: [{ label: "Step" }, { label: "Status", alignment: "end" }] },
                    [["Draft", "Done"]],
                ),
            },
        });

        const headings = wrapper.findAll('[data-slot="repeatable-entry-table-heading"]');

        expect(headings[1]!.classes()).toContain("text-end");
        expect(headings[0]!.classes()).not.toContain("text-end");
    });

    it("lets a heading wrap only when the column asked", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: repeatableNode(
                    { tableColumns: [{ label: "Step" }, { label: "A rather long status heading", wrapHeader: true }] },
                    [["Draft", "Done"]],
                ),
            },
        });

        const headings = wrapper.findAll('[data-slot="repeatable-entry-table-heading"]');

        expect(headings[0]!.classes()).toContain("whitespace-nowrap");
        expect(headings[1]!.classes()).toContain("whitespace-normal");
    });

    it("draws the entry's own empty state rather than a headed table over no rows", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "repeatable-entry",
                    props: { label: "Steps", placeholder: "No steps yet", tableColumns: TWO_COLUMNS },
                } as OrielNode,
            },
        });

        expect(wrapper.find('[data-slot="repeatable-entry-placeholder"]').text()).toBe("No steps yet");
        expect(wrapper.find('[data-slot="repeatable-entry-table"]').exists()).toBe(false);
    });

    it("tolerates an empty column list by staying stacked", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: repeatableNode({ tableColumns: [] }, [["Draft", "Done"]]) },
        });

        expect(wrapper.find('[data-slot="repeatable-entry-table"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="repeatable-entry-items"]').exists()).toBe(true);
    });
});
