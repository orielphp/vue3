import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielTableSummaryRow from "@/components/table/OrielTableSummaryRow.vue";
import type { TableSummaryEntry } from "@/composables/orielTableState";

// v5 binds a summarizer's base bag on its own element, the div that holds its label and value.
// Oriel draws that div per entry in the column's summary cell, so the entry's bag binds there, in
// the cell under its column and in the heading cell a first column's summary shares.
const BAG = { "data-testid": "summarizer", onfocus: "void 0", class: "author-class" };
const COLUMNS = [{ key: "name" }, { key: "budget" }];

function row(values: Record<string, string | TableSummaryEntry[]>, extra: Record<string, unknown> = {}) {
    return mount(OrielTableSummaryRow, {
        props: { row: { heading: "Total", values }, columns: COLUMNS, hasSelection: false, hasRecordActions: false, actionsBeforeCells: false, actionsBeforeColumns: false, stacked: false, ...extra },
        attachTo: document.body,
    });
}

describe("a summarizer's bag", () => {
    it("lands on that entry's div in its column's cell, once, beside a sibling that has none", () => {
        const wrapper = row({ budget: [{ value: "20", extraAttributes: BAG }, { label: "Rows", value: "2" }] });
        const landed = wrapper.findAll("[data-testid='summarizer']");

        expect(landed).toHaveLength(1);
        expect(landed[0]!.element.tagName).toBe("DIV");
        expect(landed[0]!.attributes("onfocus")).toBe("void 0");
        expect(landed[0]!.classes()).toContain("author-class");
        expect(landed[0]!.text()).toBe("20");
        expect(wrapper.get("[data-oriel-summary-cell]").findAll("div")).toHaveLength(2);
    });

    it("lands on the shared entry in the heading cell when the first column carries the summary", () => {
        const wrapper = row({ name: [{ value: "5", extraAttributes: BAG }] });

        expect(wrapper.get("[data-oriel-summary-heading] [data-testid='summarizer']").text()).toBe("5");
    });

    it("lands on the shared entry in a row header too", () => {
        const wrapper = row({ name: [{ value: "5", extraAttributes: BAG }] }, { headingIsRowHeader: true });

        expect(wrapper.get("th[data-oriel-summary-heading] [data-testid='summarizer']").text()).toBe("5");
    });

    it("draws no bag for a bare string value, the shape the server keeps when none is set", () => {
        const wrapper = row({ budget: "20" });

        expect(wrapper.find("[data-testid='summarizer']").exists()).toBe(false);
        expect(wrapper.get("[data-oriel-summary-cell]").text()).toBe("20");
    });
});
