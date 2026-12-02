import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Renderer R5-09: the Chart.js loader is module state for the tab's life. A failed chunk load must
 * not stay cached (the next chart asks again, as lazyComponent does for a failed adapter chunk), and
 * a plugin registered after the first chart must reach the next chart, as v5 passes its plugin list
 * to every chart it builds.
 */
const registered: unknown[][] = [];
const runtime = { fails: false };

function fakeRuntime() {
    const named = (name: string) => ({ id: name });
    const Chart = { register: (...items: unknown[]) => void registered.push(items) };

    return Object.fromEntries([
        ["Chart", Chart],
        ...["BarController", "LineController", "PieController", "DoughnutController", "PolarAreaController", "RadarController", "ScatterController", "BubbleController", "BarElement", "LineElement", "PointElement", "ArcElement", "CategoryScale", "LinearScale", "RadialLinearScale", "Filler", "Legend", "Tooltip", "Title"].map((name) => [name, named(name)]),
    ]);
}

vi.mock("@/lib/chartRuntime", () => {
    if (runtime.fails) {
        throw new Error("Failed to fetch dynamically imported module");
    }

    return fakeRuntime();
});

beforeEach(() => {
    vi.resetModules();
    registered.length = 0;
    runtime.fails = false;
});

describe("the chart loader", () => {
    it("asks for the library again after a failed load", async () => {
        const { loadChart } = await import("@/lib/chart");

        runtime.fails = true;
        await expect(loadChart()).rejects.toThrow();

        runtime.fails = false;
        vi.resetModules();
        await expect(loadChart()).resolves.toBeDefined();
    });

    it("registers a plugin added after the first chart loaded, for the next chart", async () => {
        const { loadChart, registerChartPlugins } = await import("@/lib/chart");
        const early = { id: "early" };
        const late = { id: "late" };

        registerChartPlugins(early);
        await loadChart();
        expect(registered.flat()).toContain(early);

        registerChartPlugins(late);
        await loadChart();

        expect(registered.flat()).toContain(late);
    });
});
