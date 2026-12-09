import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import OrielTable from "@/components/OrielTable.vue";

// The column footer row (ADR-0174): content the author put under a column, one cell per visible
// column in the order the reader sees, in the table's one tfoot after any summary rows.

const text = (content: string) => ({ type: "text", props: { content } });
const action = (label: string) => ({ type: "action", props: { label, action: `/plans/${label}` } });

const COLUMNS = [
    { key: "feature", label: "Feature", footer: [text("Whole plan")] },
    { key: "plan_pro", label: "Pro", align: "center", footer: [action("Enable all"), action("Disable all")] },
    { key: "plan_team", label: "Team", align: "end" },
];

const ROWS = [
    { _key: "1", feature: "Exports", plan_pro: true, plan_team: true },
    { _key: "2", feature: "Audit log", plan_pro: false, plan_team: true },
];

function table(overrides: Record<string, unknown> = {}) {
    return mount(OrielTable, {
        props: {
            id: "plans",
            columns: COLUMNS,
            rows: ROWS,
            pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] },
            ...overrides,
        },
    });
}

type Wrapper = ReturnType<typeof table>;

const footerRow = (wrapper: Wrapper) => wrapper.find("tfoot [data-oriel-footer-row]");
const footerKeys = (wrapper: Wrapper) => wrapper.findAll("[data-oriel-footer-cell]").map((cell) => cell.attributes("data-oriel-footer-key"));

beforeEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
});

describe("the column footer row", () => {
    it("draws one tfoot row of td cells, one under each column, an empty one where a column has no footer", () => {
        const wrapper = table();
        const cells = wrapper.findAll("[data-oriel-footer-cell]");

        expect(wrapper.findAll("tfoot")).toHaveLength(1);
        expect(footerKeys(wrapper)).toEqual(["feature", "plan_pro", "plan_team"]);
        expect(cells.map((cell) => cell.element.tagName)).toEqual(["TD", "TD", "TD"]);
        expect(cells[0]!.text()).toBe("Whole plan");
        expect(cells[1]!.findAll("button").map((button) => button.text())).toEqual(["Enable all", "Disable all"]);
        expect(cells[2]!.text()).toBe("");
        expect(cells[2]!.find("button").exists()).toBe(false);
    });

    it("draws no row, and no tfoot, when no column has a footer", () => {
        const wrapper = table({ columns: COLUMNS.map(({ footer: _footer, ...column }) => column) });

        expect(wrapper.find("tfoot").exists()).toBe(false);
        expect(wrapper.find("[data-oriel-footer-row]").exists()).toBe(false);
    });

    it("draws no row for the empty state", () => {
        const wrapper = table({ rows: [], pagination: undefined });

        expect(wrapper.find("[data-oriel-footer-row]").exists()).toBe(false);
    });

    it("follows each column's alignment, with the nodes stacked in a column of that alignment", () => {
        const cells = table().findAll("[data-oriel-footer-cell]");
        const content = (index: number) => cells[index]!.find(":scope > div").classes();

        expect(cells[1]!.classes()).toContain("text-center");
        expect(content(1)).toEqual(expect.arrayContaining(["flex", "flex-col", "items-center", "gap-2"]));
        expect(cells[0]!.classes()).not.toContain("text-center");
        expect(content(0)).toContain("items-start");

        const end = table({ columns: [{ key: "total", footer: [text("Sum")], align: "end" }] }).get("[data-oriel-footer-cell]");

        expect(end.classes()).toContain("text-end");
        expect(end.get(":scope > div").classes()).toContain("items-end");
    });

    it("draws the row after the summary rows, in the one tfoot, and takes the Summary label off the group", () => {
        const summaries = [{ heading: "Total", values: { plan_team: "2" } }];
        const wrapper = table({ summaries });

        expect(wrapper.findAll("tfoot")).toHaveLength(1);
        expect(wrapper.findAll("tfoot tr").map((row) => row.attributes("data-oriel-summary-row") ?? "footer")).toEqual(["Total", "footer"]);
        expect(wrapper.get("tfoot").attributes("aria-label")).toBeUndefined();

        // POSITIVE CONTROL: with no footer row the group keeps its label.
        const plain = table({ summaries, columns: COLUMNS.map(({ footer: _footer, ...column }) => column) });

        expect(plain.get("tfoot").attributes("aria-label")).toBe("Summary");
    });

    it("keeps the cell count of a body row, with the selection and actions cells empty", () => {
        const wrapper = table({
            selectable: true,
            recordActions: [action("Open")],
        });
        const cells = footerRow(wrapper).findAll("td");
        const bodyCells = wrapper.findAll("tbody tr")[0]!.findAll("td");

        expect(cells).toHaveLength(bodyCells.length);
        expect(cells[0]!.text()).toBe("");
        expect(cells.at(-1)!.text()).toBe("");
        expect(footerKeys(wrapper)).toEqual(["feature", "plan_pro", "plan_team"]);
    });

    it("draws no cell for a column toggled off, and no row once every column with a footer is", async () => {
        const columns = [
            { key: "feature", label: "Feature", footer: [text("Whole plan")] },
            { key: "plan_pro", label: "Pro", toggleable: true, toggledHiddenByDefault: true, footer: [action("Enable all")] },
            { key: "plan_team", label: "Team" },
        ];
        const wrapper = table({ columns });

        await nextTick();

        expect(footerKeys(wrapper)).toEqual(["feature", "plan_team"]);
        expect(wrapper.findAll("tfoot button")).toHaveLength(0);

        const onlyHidden = table({ columns: columns.map((column) => (column.key === "feature" ? { key: "feature", label: "Feature" } : column)) });

        await nextTick();

        expect(onlyHidden.find("[data-oriel-footer-row]").exists()).toBe(false);
    });

    it("carries a footer with its column when the columns are reordered", async () => {
        window.localStorage.setItem("oriel:columns:plans", JSON.stringify({ order: ["plan_team", "plan_pro", "feature"], hidden: [] }));

        const wrapper = table({ reorderableColumns: true, columnManager: { key: "plans" } });

        await nextTick();

        expect(wrapper.findAll("th[data-oriel-col-key]").map((th) => th.attributes("data-oriel-col-key"))).toEqual(["plan_team", "plan_pro", "feature"]);
        expect(footerKeys(wrapper)).toEqual(["plan_team", "plan_pro", "feature"]);
        expect(wrapper.findAll("[data-oriel-footer-cell]")[1]!.findAll("button")).toHaveLength(2);
    });

    it("keeps an action's accessible name and draws nothing as a summary", () => {
        const wrapper = table();

        expect(wrapper.findAll("tfoot button").map((button) => button.text())).toEqual(["Enable all", "Disable all"]);
        expect(wrapper.find("tfoot [data-oriel-summary-row]").exists()).toBe(false);
        expect(wrapper.find("tfoot [data-oriel-summary-cell]").exists()).toBe(false);
    });
});

describe("stacked below sm", () => {
    function stub(width: number): void {
        vi.stubGlobal("matchMedia", (query: string) => ({
            matches: width >= 640 || !/min-width/.test(query),
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
        }));
    }

    it("draws each footer under its own column label, an empty cell hidden, as a summary row is", () => {
        stub(390);

        const wrapper = table({ stackedOnMobile: true });
        const cells = wrapper.findAll("[data-oriel-footer-cell]");

        expect(footerRow(wrapper).classes()).toContain("block");
        expect(cells.map((cell) => cell.find('[data-slot="table-cell-label"]').exists() ? cell.get('[data-slot="table-cell-label"]').text() : null)).toEqual(["Feature", "Pro", null]);
        expect(cells[2]!.classes()).toContain("sr-only");
    });
});
