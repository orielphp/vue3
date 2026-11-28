import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import OrielTable from "@/components/OrielTable.vue";
import OrielTableContentHeader from "@/components/table/OrielTableContentHeader.vue";
import { installConsoleGuard } from "./console-guard";

/**
 * stackedOnMobile(): below sm each row draws as a block of label and value pairs and the header
 * row's controls move above the body, while from sm up the table is the table it always was. The
 * viewport is stubbed through `matchMedia`, so every test names the width it draws at.
 */

enableAutoUnmount(afterEach);
installConsoleGuard();

type Listener = () => void;

const MIN_WIDTHS: Record<string, number> = { "40rem": 640, "48rem": 768, "64rem": 1024, "80rem": 1280, "96rem": 1536 };

function stubViewport(initialWidth: number): (width: number) => void {
    let width = initialWidth;
    const all = new Set<Listener>();

    vi.stubGlobal("matchMedia", (query: string) => {
        const minWidth = MIN_WIDTHS[/min-width: ([\d.]+rem)/.exec(query)![1]!]!;

        return {
            get matches() {
                return width >= minWidth;
            },
            addEventListener: (_event: string, listener: Listener) => all.add(listener),
            removeEventListener: (_event: string, listener: Listener) => all.delete(listener),
        };
    });

    return (next) => {
        width = next;
        all.forEach((listener) => listener());
    };
}

const ROWS = [
    { _key: "1", name: "Ada Lovelace", email: "ada@example.com", plan: "Pro", _url: "/members/1" },
    { _key: "2", name: "Grace Hopper", email: "grace@example.com", plan: "Free", _url: "/members/2" },
];

function table(overrides: Record<string, unknown> = {}) {
    return mount(OrielTable, {
        props: {
            id: "members",
            stackedOnMobile: true,
            columns: [{ key: "name", label: "Name", sortable: true }, { key: "email", label: "Email" }, { key: "plan", label: "Plan" }],
            rows: ROWS,
            pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] },
            ...overrides,
        },
    });
}

const labelsOf = (row: ReturnType<ReturnType<typeof table>["findAll"]>[number]): string[] =>
    row.findAll('[data-slot="table-cell-label"]').map((label) => label.text());

beforeEach(() => {
    window.localStorage.clear();
});

describe("below the sm breakpoint", () => {
    it("draws no visible header row and labels every cell with its column", () => {
        stubViewport(390);
        const wrapper = table();

        // A header row only screen readers and axe's td-has-header see, one <th scope="col"> over
        // each cell, with no control in it: the sort and selection controls sit above the body.
        const header = wrapper.get('[data-slot="table-stacked-header-row"]');

        expect(header.classes()).toContain("sr-only");
        expect(header.findAll('th[scope="col"]').map((cell) => cell.text())).toEqual(["Name", "Email", "Plan"]);
        expect(header.findAll("button, [role=checkbox]").length).toBe(0);

        const bodyRows = wrapper.findAll('tbody [data-slot="table-row"]');

        expect(bodyRows.length).toBe(2);
        expect(labelsOf(bodyRows[0]!)).toEqual(["Name", "Email", "Plan"]);
        expect(bodyRows[0]!.classes()).toContain("block");
        expect(bodyRows[0]!.findAll("td").every((cell) => cell.classes().includes("block"))).toBe(true);
    });

    it("gives every data cell a header in its own column, the selection and actions cells included", () => {
        stubViewport(390);
        const wrapper = table({
            toolbarActions: [{ type: "bulk-action", props: { label: "Archive", action: "/members/archive" } }],
            recordActions: [{ type: "action", props: { label: "Edit", url: "/members/{key}/edit" } }],
        });
        const headers = wrapper.get('[data-slot="table-stacked-header-row"]').findAll("th");

        for (const row of wrapper.findAll('tbody [data-slot="table-row"]')) {
            expect(row.findAll("td").length).toBe(headers.length);
        }

        expect(headers.at(-1)!.text()).toBe("Actions");
    });

    it("gives every loading row a cell under each header, so a withheld table's headers keep their columns", () => {
        stubViewport(390);
        const wrapper = table({
            withheld: "visible",
            toolbarActions: [{ type: "bulk-action", props: { label: "Archive", action: "/members/archive" } }],
            recordActions: [{ type: "action", props: { label: "Edit", url: "/members/{key}/edit" } }],
        });
        const headers = wrapper.get('[data-slot="table-stacked-header-row"]').findAll("th");
        const rows = wrapper.findAll('tbody [data-slot="table-row"]');

        expect(rows.length).toBeGreaterThan(0);

        for (const row of rows) {
            expect(row.findAll("td").length).toBe(headers.length);
            // Only the column cells draw a bar; the selection and actions cells are drawn for the header model alone.
            expect(row.findAll("td:not(.sr-only)").length).toBe(3);
        }
    });

    it("moves the sort choice above the body, listing every sortable column", () => {
        stubViewport(390);
        const wrapper = table();

        expect(wrapper.find('[data-slot="table-layout-header"]').exists()).toBe(true);
        expect(wrapper.find("table").element.previousElementSibling?.getAttribute("data-slot") ?? wrapper.find("table").element.parentElement?.previousElementSibling?.getAttribute("data-slot")).toBe(
            "table-layout-header",
        );
    });

    it("offers a sortable column the viewport took off as a sort choice, and not one the reader toggled away", () => {
        stubViewport(390);
        const wrapper = table({
            columns: [
                { key: "name", label: "Name", sortable: true },
                { key: "plan", label: "Plan", sortable: true, visibleFrom: "lg" },
                { key: "email", label: "Email", sortable: true, toggleable: true, toggledHiddenByDefault: true },
            ],
        });

        const offered = wrapper.findComponent(OrielTableContentHeader).props("sortableColumns") as { key: string }[];

        // Plan is off the screen and still orders the rows; Email was toggled away by default.
        expect(offered.map((column) => column.key)).toEqual(["name", "plan"]);
    });

    it("keeps the row link on a cell that is drawn", () => {
        stubViewport(390);
        const wrapper = table();

        expect(wrapper.findAll("tbody a").length).toBe(2);
        expect(wrapper.findAll("tbody a")[0]!.text()).toBe("Ada Lovelace");
    });

    it("lets a selection checkbox ride the row's corner and moves the page checkbox above the body", () => {
        stubViewport(390);
        const wrapper = table({ selectable: true });

        expect(wrapper.find('[data-slot="table-layout-header"] [data-slot="table-select-page"]').exists()).toBe(true);
        expect(wrapper.findAll("thead [data-slot=\"table-select-page\"]").length).toBe(0);

        const rowCell = wrapper.find('tbody [data-slot="table-select-row"]').element.closest("td")!;

        expect(rowCell.className).toContain("absolute");
    });

    it("labels a summary row's values and drops the columns it has no value for", () => {
        stubViewport(390);
        const wrapper = table({ summaries: [{ heading: "Total", values: { plan: "2" } }] });
        const footer = wrapper.find("tfoot");

        expect([...footer.findAll('[data-slot="table-cell-label"]')].map((label) => label.text())).toEqual(["Plan"]);
        expect(footer.findAll("[data-oriel-summary-cell]:not(.sr-only)").length).toBe(1);
    });

    it("keeps each summary value under its own header, the columns it has no value for drawn hidden", () => {
        stubViewport(390);
        // Seats has no value between two that do, so a dropped cell would move Plan's value under Seats.
        const wrapper = table({
            columns: [{ key: "name", label: "Name" }, { key: "email", label: "Email" }, { key: "seats", label: "Seats" }, { key: "plan", label: "Plan" }],
            summaries: [{ heading: "Total", values: { email: "3", plan: "2" } }],
            toolbarActions: [{ type: "bulk-action", props: { label: "Archive", action: "/members/archive" } }],
            recordActions: [{ type: "action", props: { label: "Edit", url: "/members/{key}/edit" } }],
        });
        const headers = wrapper.get('[data-slot="table-stacked-header-row"]').findAll("th").map((cell) => cell.text());
        const cells = wrapper.get("tfoot tr").findAll("td, th");
        // Each cell's column is where its colspan run starts, as the table model counts it.
        const columnOf = (target: Element): number => {
            let column = 0;

            for (const cell of cells) {
                if (cell.element === target) {
                    return column;
                }

                column += Number(cell.attributes("colspan") ?? 1);
            }

            return -1;
        };

        expect(cells.reduce((total, cell) => total + Number(cell.attributes("colspan") ?? 1), 0)).toBe(headers.length);
        expect(headers[columnOf(wrapper.get('tfoot [data-oriel-summary-key="email"]').element)]).toBe("Email");
        expect(headers[columnOf(wrapper.get('tfoot [data-oriel-summary-key="plan"]').element)]).toBe("Plan");
    });

    it("draws no summary row whose every value sits in a column that is not drawn, and draws it from the width that has one", () => {
        const summaries = [{ heading: "Total", values: { plan: "2" } }];
        const columns = [{ key: "name", label: "Name" }, { key: "plan", label: "Plan", visibleFrom: "lg" }];

        stubViewport(390);

        expect(table({ summaries, columns }).findAll("[data-oriel-summary-row]").length).toBe(0);

        stubViewport(1280);

        // POSITIVE CONTROL: the same row is there where the column is drawn.
        expect(table({ summaries, columns, stackedOnMobile: undefined }).findAll("[data-oriel-summary-row]").length).toBe(1);
    });

    it("does not warn that a summarized first column shares the heading's cell, which a stacked row never does", () => {
        stubViewport(390);

        // The console guard fails a test on a warning, so reaching the assertion is the proof.
        expect(table({ summaries: [{ heading: "Total", values: { name: "2" } }] }).findAll("[data-oriel-summary-row]").length).toBe(1);
    });

    it("draws what the viewport leaves, labelled", () => {
        stubViewport(390);
        const wrapper = table({
            columns: [{ key: "name", label: "Name" }, { key: "email", label: "Email", visibleFrom: "lg" }, { key: "plan", label: "Plan" }],
        });

        expect(labelsOf(wrapper.findAll('tbody [data-slot="table-row"]')[0]!)).toEqual(["Name", "Plan"]);
    });

    it("draws the stacked search row with a label per input, its other cells visually hidden so each keeps its column's header", () => {
        stubViewport(390);
        const wrapper = table({
            columns: [{ key: "name", label: "Name", searchable: true, individuallySearchable: true }, { key: "email", label: "Email" }],
            bulkActions: [{ type: "action", props: { label: "Delete", key: "delete" } }],
            recordActions: [{ type: "action", props: { label: "Edit", key: "edit" } }],
        });
        const searchRow = wrapper.find('[data-slot="table-column-search-row"]');
        const cells = searchRow.findAll("td");

        expect(cells.length).toBe(wrapper.findAll('[data-slot="table-stacked-header-row"] th').length);
        expect(cells.filter((cell) => !cell.classes().includes("sr-only")).map((cell) => cell.find('[data-slot="table-cell-label"]').text())).toEqual(["Name"]);
    });
});

describe("from the sm breakpoint up", () => {
    it("is the ordinary table: a header row, no labels, no block cells", () => {
        stubViewport(1280);
        const wrapper = table();

        expect(wrapper.findAll("th").length).toBe(3);
        expect(wrapper.findAll('[data-slot="table-cell-label"]').length).toBe(0);
        expect(wrapper.find('[data-slot="table-layout-header"]').exists()).toBe(false);
        expect(wrapper.find("tbody tr").classes()).not.toContain("block");
    });

    it("is the ordinary table at the sm boundary itself", () => {
        stubViewport(640);

        expect(table().findAll("th").length).toBe(3);
    });
});

describe("the switch", () => {
    it("follows the viewport across sm with no remount", async () => {
        const resize = stubViewport(1280);
        const wrapper = table();

        expect(wrapper.findAll("th").length).toBe(3);

        resize(390);
        await nextTick();

        expect(wrapper.findAll('th button[data-slot="table-sort-column"]').length).toBe(0);
        expect(wrapper.find('[data-slot="table-stacked-header-row"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-cell-label"]').length).toBe(6);

        resize(1280);
        await nextTick();

        expect(wrapper.findAll("th").length).toBe(3);
        expect(wrapper.find('[data-slot="table-stacked-header-row"]').exists()).toBe(false);
        expect(wrapper.findAll('[data-slot="table-cell-label"]').length).toBe(0);
    });

    it("never stacks a table that did not ask, whatever the width", () => {
        stubViewport(390);

        expect(table({ stackedOnMobile: undefined }).findAll("th").length).toBe(3);
    });

    it("never stacks a columns-layout table, which the server refuses to pair with the flag", () => {
        stubViewport(390);
        const wrapper = table({ columnsLayout: true, columns: [{ type: "stack", children: [{ key: "name" }, { key: "email" }] }] });

        expect(wrapper.find("table").exists()).toBe(false);
        expect(wrapper.findAll('[data-slot="table-cell-label"]').length).toBe(0);
    });
});
