import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import OrielChart from "@/components/OrielChart.vue";

type DrawnConfig = { data: { datasets: Array<Record<string, unknown>> }; options: { plugins: { legend: Record<string, unknown> } } };

const hoisted = vi.hoisted(() => ({ configs: [] as DrawnConfig[] }));

vi.mock("@/lib/chart", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/chart")>()),
    // jsdom resolves no custom property, so every token would read as currentColor; the name keeps
    // each palette entry distinct.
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

/**
 * A dataset's own Chart.js options reach the constructor, under the keys the renderer maps. The
 * mapped keys winning is asserted beside the option surviving: "options are merged" and "options
 * replace the mapping" look alike on a draw that sets only `type`.
 */
async function drawnDatasets(datasets: unknown[], type = "bar", labels = ["A", "B"]): Promise<Array<Record<string, unknown>>> {
    hoisted.configs.length = 0;
    mount(OrielChart, { props: { heading: "Revenue", type, labels, datasets: datasets as never } });
    await flushPromises();

    return hoisted.configs[0]?.data.datasets ?? [];
}

describe("chart dataset options", () => {
    it("merges a series' options into its dataset, so a mixed and a dual axis chart can be drawn", async () => {
        const drawn = await drawnDatasets([
            { label: "Revenue", data: [1, 2] },
            { label: "Margin", data: [3, 4], options: { type: "line", yAxisID: "y1", fill: true } },
        ]);

        expect(drawn[1]).toMatchObject({ type: "line", yAxisID: "y1", fill: true, label: "Margin", data: [3, 4] });
        expect(drawn[0]).not.toHaveProperty("type");
    });

    it("lets the mapped keys win over an option of the same name", async () => {
        const drawn = (await drawnDatasets([
            { label: "Mapped", data: [1, 2], options: { label: "Overridden", data: [9, 9], borderWidth: 5 } },
        ]))[0] ?? {};

        expect(drawn.label).toBe("Mapped");
        expect(drawn.data).toEqual([1, 2]);
        // Not a mapped key: the renderer's default is only a default.
        expect(drawn.borderWidth).toBe(5);
    });

    it("keeps the renderer's defaults for a series with no options", async () => {
        const [drawn] = await drawnDatasets([{ label: "Plain", data: [1, 2] }]);

        expect(drawn).toMatchObject({ borderWidth: 2, tension: 0.3 });
    });
});

describe("a dataset's outline (ADR-0161 member 2)", () => {
    it("keeps the series' own borderColor, as v5 does", async () => {
        const [drawn] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { borderColor: "#123456" } }]);

        expect(drawn!.borderColor).toBe("#123456");
    });

    it("outlines a series in its own backgroundColor, not the primary colour", async () => {
        const [drawn] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { backgroundColor: "#abcdef" } }]);

        expect(drawn!.borderColor).toBe("#abcdef");
    });

    it("outlines slices in the surface colour behind them, as v5 does, and a bar series in its own colour, the positive control", async () => {
        const [slices] = await drawnDatasets([{ label: "Share", data: [5, 3] }], "doughnut");
        const [bars] = await drawnDatasets([{ label: "Revenue", data: [5, 3] }]);

        expect(slices!.borderColor).not.toEqual(slices!.backgroundColor);
        expect(bars!.borderColor).toBe("token:primary");
    });
});

describe("the legend (ADR-0161 member 2)", () => {
    it.each([
        ["a single series bar chart", "bar"],
        ["a doughnut", "doughnut"],
        ["a pie", "pie"],
    ])("is drawn below %s, as v5 draws it", async (_name, type) => {
        await drawnDatasets([{ label: "Revenue", data: [5, 3] }], type);

        expect(hoisted.configs[0]!.options.plugins.legend).toMatchObject({ display: true, position: "bottom" });
    });
});

describe("a pie, doughnut or polar area dataset's slices", () => {
    it.each(["pie", "doughnut", "polarArea"])("gives each %s slice its own palette colour", async (type) => {
        const [drawn] = await drawnDatasets([{ label: "Share", data: [5, 3, 2] }], type, ["A", "B", "C"]);

        expect(drawn!.backgroundColor).toEqual(["token:primary", "token:info", "token:success"]);
    });

    it("keeps one colour for a slice chart's dataset that names its own", async () => {
        const [drawn] = await drawnDatasets([{ label: "Share", data: [5, 3, 2], color: "warning" }], "pie", ["A", "B", "C"]);

        expect(drawn!.backgroundColor).toBe("token:warning");
    });

    it("keeps one colour per dataset on a bar chart, which is the positive control", async () => {
        const [drawn] = await drawnDatasets([{ label: "Revenue", data: [5, 3] }]);

        expect(drawn!.backgroundColor).toBe("token:primary");
    });

    it("lets the author's own backgroundColor win", async () => {
        const [drawn] = await drawnDatasets([{ label: "Share", data: [5, 3], options: { backgroundColor: ["#111", "#222"] } }], "pie");

        expect(drawn!.backgroundColor).toEqual(["#111", "#222"]);
    });
});
