import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import OrielChart from "@/components/OrielChart.vue";

type Axis = { grid?: { display?: boolean; color?: unknown }; border?: { display?: boolean }; ticks?: { color?: unknown } };
type DrawnConfig = { options: { scales?: { x: Axis; y: Axis } & Record<string, Axis>; plugins: { legend: unknown; tooltip: unknown } } };

const hoisted = vi.hoisted(() => ({ configs: [] as DrawnConfig[] }));

vi.mock("@/lib/chart", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/chart")>()),
    chartColorValue: (_element: Element, color: string | undefined) => `token:${color ?? "primary"}`,
    loadChart: () =>
        Promise.resolve(
            class {
                constructor(_canvas: unknown, config: DrawnConfig) {
                    hoisted.configs.push(config);
                }

                destroy(): void {}
            },
        ),
}));

async function drawnOptions(type: string, options?: Record<string, unknown>): Promise<DrawnConfig["options"]> {
    hoisted.configs.length = 0;
    mount(OrielChart, { props: { heading: "Revenue", type, labels: ["A", "B"], datasets: [{ label: "Series", data: [1, 2] }] as never, options } });
    await vi.waitUntil(() => hoisted.configs.length > 0);

    return hoisted.configs[0]!.options;
}

const drawnScales = async (type: string) => (await drawnOptions(type)).scales;

// v5's chart.js (widgets/resources/js/components/chart.js:120-134, 277-278): no axis borders, no x
// grid, and the themed grid colour on every chart with x and y axes, scatter and bubble included.
describe("chart scales", () => {
    it.each(["bar", "line", "scatter", "bubble"])("hides the x grid and both borders and themes the y grid of a %s chart", async (type) => {
        const scales = await drawnScales(type);

        expect(scales?.x).toMatchObject({ grid: { display: false }, border: { display: false } });
        expect(scales?.y).toMatchObject({ border: { display: false } });
        expect(scales?.y.grid?.display).toBeUndefined();
        expect(scales?.y.grid?.color).toBeDefined();
        expect(scales?.y.ticks?.color).toBeDefined();
    });

    it("leaves a slice chart's scales to Chart.js", async () => {
        expect(await drawnScales("doughnut")).toBeUndefined();
    });
});

// A page setting one key of an axis used to replace every axis, so its labels fell back to Chart.js's
// own gray, unreadable on a dark card.
describe("a chart's own options", () => {
    it("merge into the themed axes, the page's keys winning", async () => {
        const themed = await drawnScales("bar");
        const scales = (await drawnOptions("bar", { indexAxis: "y", scales: { x: { beginAtZero: true, grid: { display: true } } } })).scales;

        expect(scales?.x).toMatchObject({ beginAtZero: true, grid: { display: true, color: themed?.x.grid?.color }, ticks: themed?.x.ticks, border: { display: false } });
        expect(scales?.y).toEqual(themed?.y);
    });

    it("theme an axis the page adds, on a slice chart too", async () => {
        const themed = await drawnScales("bar");

        expect((await drawnOptions("bar", { scales: { y1: { position: "right" } } })).scales?.y1).toMatchObject({ position: "right", ticks: themed?.y.ticks });
        expect((await drawnOptions("polarArea", { scales: { r: { min: 0 } } })).scales).toMatchObject({ r: { min: 0, ticks: themed?.y.ticks } });
    });

    it("merge into the legend, and can still turn it off", async () => {
        expect((await drawnOptions("bar", { plugins: { legend: { position: "top" } } })).plugins).toMatchObject({
            legend: { display: true, position: "top", labels: { color: expect.anything() } },
            tooltip: { enabled: true },
        });
        expect((await drawnOptions("bar", { plugins: { legend: false } })).plugins.legend).toBe(false);
    });
});

describe("chart heading", () => {
    it.each([{}, { collapsible: true }])("is a heading, as a section's is (%o)", (props) => {
        const wrapper = mount(OrielChart, { props: { heading: "Revenue", type: "bar", labels: [], datasets: [], ...props } });

        expect(wrapper.get("h2").text()).toBe("Revenue");
        expect(wrapper.find("h2 button[aria-expanded]").exists()).toBe("collapsible" in props);
    });
});

// v5's frame (widgets/resources/css/chart-widget.css): square below a 24rem wide card body, 1.5 wide
// from it, unless maxHeight() sets the height.
describe("chart frame", () => {
    it("draws a square frame that widens from a 24rem card body, with no fixed height", () => {
        const wrapper = mount(OrielChart, { props: { heading: "Revenue", type: "bar", labels: ["A"], datasets: [{ label: "S", data: [1] }] as never } });
        const frame = wrapper.get('[data-slot="chart-canvas"]');

        expect(frame.classes()).toEqual(expect.arrayContaining(["aspect-square", "@sm:aspect-[1.5]"]));
        expect(frame.attributes("style") ?? "").not.toContain("height");
        expect(frame.element.parentElement?.classList.contains("@container")).toBe(true);
    });

    it("keeps a maxHeight() chart at that height, as the positive control", () => {
        const wrapper = mount(OrielChart, { props: { heading: "Revenue", type: "bar", labels: ["A"], datasets: [{ label: "S", data: [1] }] as never, maxHeight: "14rem" } });
        const frame = wrapper.get('[data-slot="chart-canvas"]');

        expect(frame.attributes("style")).toContain("height: 14rem");
        expect(frame.classes()).not.toContain("aspect-square");
    });
});

describe("chart empty state", () => {
    it("takes the chart's frame, so a chart that fills later does not move the page", () => {
        const wrapper = mount(OrielChart, { props: { heading: "Revenue", type: "bar", labels: [], datasets: [] as never } });

        expect(wrapper.get('[data-slot="chart-empty-state"]').classes()).toEqual(expect.arrayContaining(["aspect-square", "@sm:aspect-[1.5]"]));
    });
});
