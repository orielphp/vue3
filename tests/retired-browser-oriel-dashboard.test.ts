import { mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import OrielChart from "@/components/OrielChart.vue";

const plotted = {
    heading: "Projects created",
    description: "The last six months, by month created.",
    type: "bar",
    labels: ["March", "April"],
    datasets: [{ label: "Created", data: [1, 1] }],
};

it("names the canvas from its heading and description, joined as v5 joins them", () => {
    const wrapper = mount(OrielChart, { props: plotted });

    expect(wrapper.get("canvas").attributes("role")).toBe("img");
    expect(wrapper.get("canvas").attributes("aria-label")).toBe("Projects created. The last six months, by month created.");
});

it("draws a chart with nothing to plot as an empty state, and a chart with points as a canvas", () => {
    const empty = mount(OrielChart, {
        props: {
            heading: "Invoices raised",
            type: "bar",
            labels: [],
            datasets: [{ label: "Raised", data: [] }],
            emptyStateHeading: "No invoices yet",
            emptyStateIcon: "inbox",
        },
    });

    expect(empty.get('[data-slot="chart-empty-state"] p').text()).toBe("No invoices yet");
    expect(empty.find('[data-slot="chart-empty-icon"]').exists()).toBe(true);
    expect(empty.find("canvas").exists()).toBe(false);
    expect(empty.find('[data-slot="chart-canvas"]').exists()).toBe(false);

    const control = mount(OrielChart, { props: plotted });

    expect(control.find('[data-slot="chart-canvas"]').exists()).toBe(true);
    expect(control.find('[data-slot="chart-empty-state"]').exists()).toBe(false);
});
