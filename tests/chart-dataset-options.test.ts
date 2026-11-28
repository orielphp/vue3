import { mount } from "@vue/test-utils";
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
    // The draw awaits chart.js' colour helpers, a real dynamic import, beside the mocked constructor.
    await vi.waitUntil(() => hoisted.configs.length > 0);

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

    // v5's normalizeDatasets: a bar darkens its own fill, a scatter copies it, and any other type keeps the
    // series colour, so a translucent area fill never thins the line drawn over it.
    it.each([
        ["bar", "rgb(171, 205, 239)", "rgb(102, 164, 226)", "rgb(68, 144, 219)"],
        ["scatter", "rgb(171, 205, 239)", "rgb(171, 205, 239)", undefined],
        ["line", "rgba(59, 130, 246, 0.1)", "token:primary", undefined],
        ["radar", "rgba(59, 130, 246, 0.1)", "token:primary", undefined],
        ["bubble", "rgba(59, 130, 246, 0.1)", "token:primary", undefined],
    ])("outlines a %s series given only a backgroundColor as v5 does", async (type, backgroundColor, borderColor, hoverBorderColor) => {
        const [drawn] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { backgroundColor } }], type);

        expect(drawn!.backgroundColor).toBe(backgroundColor);
        expect(drawn!.borderColor).toBe(borderColor);
        expect(drawn!.hoverBorderColor).toBe(hoverBorderColor);
    });

    // v5's own helper does the darkening, so every format it parses gets v5's result; the values are
    // what chart.js/helpers' color() gives. A token is resolved to its value at draw time, as the
    // playground's hsl() palette is; an unresolved var() is left as it is, as v5 leaves it.
    it.each([
        ["three digit hex", "#fff", "rgb(204, 204, 204)", "rgb(179, 179, 179)"],
        ["six digit hex", "#3b82f6", "rgb(11, 96, 233)", "rgb(9, 84, 204)"],
        ["eight digit hex", "#3b82f680", "rgba(11, 96, 233, 0.5)", "rgba(9, 84, 204, 0.5)"],
        ["rgb", "rgb(59, 130, 246)", "rgb(11, 96, 233)", "rgb(9, 84, 204)"],
        ["rgba", "rgba(59, 130, 246, 0.1)", "rgba(11, 96, 233, 0.1)", "rgba(9, 84, 204, 0.1)"],
        ["space separated rgb", "rgb(59 130 246 / 10%)", "rgba(11, 96, 233, 0.1)", "rgba(9, 84, 204, 0.1)"],
        ["hsl", "hsl(217, 91%, 60%)", "rgb(11, 96, 234)", "rgb(9, 84, 205)"],
        ["hsla", "hsla(217, 91%, 60%, 0.5)", "rgba(11, 96, 234, 0.5)", "rgba(9, 84, 205, 0.5)"],
        ["a resolved hsl token", "hsl(0 0% 9%)", "rgb(18, 18, 18)", "rgb(16, 16, 16)"],
        ["a resolved oklch token", "oklch(0.623 0.214 259.815)", "rgb(0, 95, 238)", "rgb(0, 83, 209)"],
        ["an unresolved var()", "var(--chart-1)", "var(--chart-1)", "var(--chart-1)"],
    ])("darkens a bar's %s fill as v5 does", async (_format, backgroundColor, borderColor, hoverBorderColor) => {
        const [drawn] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { backgroundColor } }]);

        expect([drawn!.borderColor, drawn!.hoverBorderColor]).toEqual([borderColor, hoverBorderColor]);
    });

    it("darkens each of a bar series' own fills", async () => {
        const [drawn] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { backgroundColor: ["rgb(171, 205, 239)", "rgb(171, 205, 239)"] } }]);

        expect(drawn!.borderColor).toEqual(["rgb(102, 164, 226)", "rgb(102, 164, 226)"]);
    });

    it.each(["line", "scatter"])("fills a %s series' points with its outline, and keeps the series' own", async (type) => {
        const [plain] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { borderColor: "#123456" } }], type);
        const [own] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { borderColor: "#123456", pointBackgroundColor: "#654321" } }], type);
        const [bars] = await drawnDatasets([{ label: "Revenue", data: [1, 2], options: { borderColor: "#123456" } }]);

        expect(plain!.pointBackgroundColor).toBe("#123456");
        expect(own!.pointBackgroundColor).toBe("#654321");
        expect(bars).not.toHaveProperty("pointBackgroundColor");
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
