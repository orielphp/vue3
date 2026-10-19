import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import OrielChart from "@/components/OrielChart.vue";

const hoisted = vi.hoisted(() => ({ configs: [] as Array<{ data: { datasets: Array<Record<string, unknown>> } }> }));

vi.mock("@/lib/chart", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/chart")>()),
    loadChart: () =>
        Promise.resolve(
            class {
                constructor(_canvas: unknown, config: { data: { datasets: Array<Record<string, unknown>> } }) {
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
async function drawnDatasets(datasets: unknown[]): Promise<Array<Record<string, unknown>>> {
    hoisted.configs.length = 0;
    mount(OrielChart, { props: { heading: "Revenue", type: "bar", labels: ["A", "B"], datasets: datasets as never } });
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
            { label: "Mapped", data: [1, 2], options: { label: "Overridden", data: [9, 9], borderColor: "red", borderWidth: 5 } },
        ]))[0] ?? {};

        expect(drawn.label).toBe("Mapped");
        expect(drawn.data).toEqual([1, 2]);
        expect(drawn.borderColor).not.toBe("red");
        // Not a mapped key: the renderer's default is only a default.
        expect(drawn.borderWidth).toBe(5);
    });

    it("keeps the renderer's defaults for a series with no options", async () => {
        const [drawn] = await drawnDatasets([{ label: "Plain", data: [1, 2] }]);

        expect(drawn).toMatchObject({ borderWidth: 2, tension: 0.3 });
    });
});
