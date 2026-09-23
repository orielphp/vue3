import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielTable from "@/components/OrielTable.vue";
import OrielTableSummary from "@/components/table/OrielTableSummary.vue";
import { installConsoleGuard } from "./console-guard";

// ADR-0034 S4a/S4b: the footer summary region. Values arrive keyed by column and
// the renderer resolves the heading's colspan against the CURRENT visible order,
// because the server's construction guard can only see the declared order and the
// ADR-0025 manager moves columns without telling it.

const COLUMNS = [{ key: "name" }, { key: "status" }, { key: "budget", align: "end" }];

const ROWS = [
    { heading: "This page", values: { budget: "20,400" } },
    { heading: "Total", values: { budget: "143,900" } },
];

function summary(overrides: Record<string, unknown> = {}) {
    return mount(OrielTableSummary, {
        props: {
            rows: ROWS,
            columns: COLUMNS,
            hasSelection: false,
            hasRecordActions: false,
            actionsBeforeCells: false,
            actionsBeforeColumns: false,
            tr: (_key: string, fallback: string) => fallback,
            ...overrides,
        },
    });
}

/** The resolved colspan of each row's heading cell, as an integer. */
function headingSpans(wrapper: ReturnType<typeof summary>): number[] {
    return wrapper
        .findAll("[data-oriel-summary-heading]")
        .map((cell) => Number(cell.attributes("colspan")));
}

/** Total cells per footer row, which must match a body row's cell count. */
function cellCounts(wrapper: ReturnType<typeof summary>): number[] {
    return wrapper.findAll("tr").map((row) => row.findAll("td").length);
}

describe("OrielTableSummary", () => {
    const spies = installConsoleGuard();

    it("renders one footer row per summary row, in wire order", () => {
        const wrapper = summary();
        const rows = wrapper.findAll("[data-oriel-summary-row]");

        expect(rows).toHaveLength(2);
        expect(rows[0]!.attributes("data-oriel-summary-row")).toBe("This page");
        expect(rows[1]!.attributes("data-oriel-summary-row")).toBe("Total");
    });

    it("renders nothing at all for an empty rows list", () => {
        expect(summary({ rows: [] }).find("tfoot").exists()).toBe(false);
    });

    // ---- computed geometry (rule 3(c)): the heading's span, not its presence ----

    it("spans the heading across the leading run of columns carrying no summary", () => {
        // name and status carry nothing, so the heading owns both cells and the
        // number sits under budget rather than two columns to its left.
        expect(headingSpans(summary())).toEqual([2, 2]);
    });

    it("shrinks the heading span when an earlier column is also summarized", () => {
        const rows = [{ heading: "Total", values: { status: "3", budget: "143,900" } }];

        // status now carries a value, so the heading can only own name.
        expect(headingSpans(summary({ rows }))).toEqual([1]);
    });

    it("keeps the footer cell count equal to a body row's", () => {
        // A heading spanning 2 of 3 columns plus one tail cell is 2 <td>s covering
        // 3 columns. Getting this wrong shifts every summary sideways, which is
        // exactly the class of defect presence assertions cannot see.
        const wrapper = summary();

        expect(cellCounts(wrapper)).toEqual([2, 2]);
        expect(headingSpans(wrapper)[0]! + wrapper.findAll("[data-oriel-summary-cell]").length / 2).toBe(3);
    });

    it("adds the selection and action cells so the columns still line up", () => {
        const wrapper = summary({ hasSelection: true, hasRecordActions: true });

        // 1 selection + 1 heading(colspan 2) + 1 tail + 1 actions = 4 cells,
        // matching a body row that carries both extra cells.
        expect(cellCounts(wrapper)).toEqual([4, 4]);
    });

    it("places each summary under its own column key", () => {
        const cells = summary().findAll("[data-oriel-summary-cell]");

        expect(cells[0]!.attributes("data-oriel-summary-key")).toBe("budget");
        expect(cells[0]!.text()).toBe("20,400");
    });

    it("carries the column alignment into the footer cell", () => {
        // A right-aligned money column must total right-aligned, or the digits
        // stop lining up with the rows above them.
        expect(summary().findAll("[data-oriel-summary-cell]")[0]!.classes()).toContain("text-right");
    });

    it("renders an empty cell for a tail column with no summary", () => {
        const rows = [{ heading: "Total", values: { status: "3" } }];
        const cells = summary({ rows }).findAll("[data-oriel-summary-cell]");

        // status and budget are both in the tail; budget has no value on the wire,
        // which is what an empty summary cell means (ADR-0002 minimisation).
        expect(cells).toHaveLength(2);
        expect(cells[1]!.attributes("data-oriel-summary-key")).toBe("budget");
        expect(cells[1]!.text()).toBe("");
    });

    // ---- the ADR-0024 scalar-or-list cell ----

    it("renders a bare scalar value", () => {
        expect(summary().findAll("[data-oriel-summary-cell]")[0]!.text()).toBe("20,400");
    });

    it("stacks several labelled summarizers in one cell", () => {
        const rows = [
            {
                heading: "Total",
                values: {
                    budget: [
                        { label: "Sum", value: "143,900" },
                        { label: "Avg", value: "11,991" },
                    ],
                },
            },
        ];

        const cell = summary({ rows }).findAll("[data-oriel-summary-cell]")[0]!;

        expect(cell.findAll("div")).toHaveLength(2);
        expect(cell.text()).toContain("Sum");
        expect(cell.text()).toContain("143,900");
        expect(cell.text()).toContain("Avg");
    });

    // ---- the S4b degradation the construction guard structurally cannot cover ----

    it("shares the heading cell with a value when a summarized column is first visible", () => {
        // Only reachable by hiding or reordering, which the server never sees.
        // Dropping the author's value to protect the layout rule would be worse
        // than sharing the cell, so the cell carries both and dev warns.
        const wrapper = summary({ columns: [{ key: "budget", align: "end" }, { key: "name" }] });
        const heading = wrapper.findAll("[data-oriel-summary-heading]")[0]!;

        expect(Number(heading.attributes("colspan"))).toBe(1);
        expect(heading.text()).toContain("This page");
        expect(heading.text()).toContain("20,400");
        expect(spies.warn).toHaveBeenCalled();
        spies.warn.mockClear();
    });
});

// ---- the table-level wiring ----

describe("OrielTable summary region", () => {
    installConsoleGuard();

    const tableProps = {
        id: "projects",
        columns: COLUMNS,
        rows: [
            { _key: "1", name: "Apollo", status: "active", budget: "12000" },
            { _key: "2", name: "Borealis", status: "done", budget: "8400" },
        ],
        pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] },
        summaries: [{ heading: "Total", values: { budget: "20,400" } }],
    };

    it("renders the footer when the table carries summaries", () => {
        const wrapper = mount(OrielTable, { props: tableProps });

        expect(wrapper.find("[data-slot='table-summary']").exists()).toBe(true);
        expect(wrapper.find("[data-oriel-summary-cell]").text()).toBe("20,400");
    });

    it("renders no footer at all when the wire carries none", () => {
        const wrapper = mount(OrielTable, { props: { ...tableProps, summaries: undefined } });

        expect(wrapper.find("[data-slot='table-summary']").exists()).toBe(false);
    });

    it("suppresses the footer on an empty result", () => {
        // A total under no rows reads as a stray row rather than a summary.
        const wrapper = mount(OrielTable, { props: { ...tableProps, rows: [] } });

        expect(wrapper.find("[data-slot='table-summary']").exists()).toBe(false);
    });
});

// ADR-0097 D3: a group's summary row rides its descriptor and is drawn in the
// body after the group's last row, kept while the group is folded, and absent
// for a run the server gave none (a group continuing onto the next page).
describe("per-group summary rows (ADR-0097)", () => {
    installConsoleGuard();

    function grouped(overrides: Record<string, unknown> = {}) {
        return mount(OrielTable, {
            props: {
                id: "projects",
                columns: [{ key: "name" }, { key: "budget", align: "end" }],
                rows: [
                    { _key: "1", name: "Apollo", budget: "10" },
                    { _key: "2", name: "Borealis", budget: "20" },
                    { _key: "3", name: "Cygnus", budget: "5" },
                ],
                group: { key: "status", collapsible: true },
                groups: [
                    { key: "active", title: "Status: active", count: 2, summary: { heading: "Status: active summary", values: { budget: "30" } } },
                    { key: "planned", title: "Status: planned", count: 1 },
                ],
                ...overrides,
            },
        });
    }

    it("draws a group's row after its last record, and none for a run without one", () => {
        const slots = grouped().findAll("tbody tr").map((row) => row.attributes("data-slot"));

        expect(slots).toEqual(["table-group-header", "table-row", "table-row", "table-group-summary", "table-group-header", "table-row"]);
    });

    it("keeps the summary row while its group is folded", async () => {
        const wrapper = grouped();

        await wrapper.findAll('[data-slot="table-group-toggle"]')[0]!.trigger("click");

        const slots = wrapper.findAll("tbody tr").map((row) => row.attributes("data-slot"));

        expect(slots).toEqual(["table-group-header", "table-group-summary", "table-group-header", "table-row"]);
        expect(wrapper.get('[data-slot="table-group-summary"]').text()).toContain("30");
    });
});
