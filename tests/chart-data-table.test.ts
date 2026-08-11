import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielChart from "@/components/OrielChart.vue";

/**
 * ADR-0059 amendment (2026-08-11): the chart's long description is VISUALLY
 * opt-in.
 *
 * ADR-0059 D6 shipped the data table behind an always-visible `<details>`, and
 * the argument for visible-rather-than-hidden still holds for a reader who
 * wants it. What it did not weigh is that every chart on a page then carries a
 * control most readers never open. So the three states are separated: the
 * DEFAULT keeps the table in the document for assistive technology and takes
 * the disclosure away, `dataTable()` reaches ADR-0059's shipped posture, and
 * `dataTable(false)` removes the table altogether.
 *
 * The default is the interesting one to pin, because "no visible disclosure"
 * and "no table" look identical to a presence assertion that only reads
 * `<summary>`. Both halves are asserted together every time, which is the
 * suppression-needs-a-positive-control doctrine applied to one element.
 */
const numbers = {
    heading: "Projects created",
    type: "bar",
    labels: ["March", "April"],
    datasets: [{ label: "Created", data: [4, 9] }],
};

describe("the chart data table's three postures", () => {
    it("renders the table screen-reader-only with no disclosure by default", () => {
        const wrapper = mount(OrielChart, { props: numbers });

        // The suppressed half.
        expect(wrapper.find("details").exists()).toBe(false);
        expect(wrapper.find("summary").exists()).toBe(false);

        // The positive control: the numbers are still in the document, and
        // still under the same data-slot every other assertion reads them by.
        const table = wrapper.find('[data-slot="chart-table"]');
        expect(table.exists()).toBe(true);
        expect(table.classes()).toContain("sr-only");
        expect(wrapper.findAll('[data-slot="chart-table"] tbody tr')).toHaveLength(2);
        expect(wrapper.find('[data-slot="chart-table"] tbody tr td')?.text()).toBe("4");
    });

    it("promotes the table to a visible disclosure when the wire asks", () => {
        const wrapper = mount(OrielChart, { props: { ...numbers, dataTable: "visible" } });

        const details = wrapper.find("details");
        expect(details.exists()).toBe(true);
        expect(details.find("summary").exists()).toBe(true);

        const table = wrapper.find('[data-slot="chart-table"]');
        expect(table.exists()).toBe(true);
        expect(table.classes()).not.toContain("sr-only");
        expect(wrapper.findAll('[data-slot="chart-table"] tbody tr')).toHaveLength(2);
    });

    it("removes the table from the document entirely when the wire refuses it", () => {
        const wrapper = mount(OrielChart, { props: { ...numbers, dataTable: "none" } });

        expect(wrapper.find('[data-slot="chart-table"]').exists()).toBe(false);
        expect(wrapper.find("details").exists()).toBe(false);
        expect(wrapper.find("table").exists()).toBe(false);

        // The canvas is untouched by the posture: removing the alternative does
        // not remove the picture, which is exactly why the author now owes one.
        expect(wrapper.find("canvas").exists()).toBe(true);
    });

    it("keeps the canvas and its accessible name identical across all three postures", () => {
        const name = "Projects created";

        for (const dataTable of [undefined, "visible", "none"] as const) {
            const wrapper = mount(OrielChart, { props: { ...numbers, dataTable } });
            const canvas = wrapper.find("canvas");

            expect(canvas.attributes("role")).toBe("img");
            expect(canvas.attributes("aria-label")).toBe(name);
        }
    });
});
