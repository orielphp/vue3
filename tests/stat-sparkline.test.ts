import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import OrielStat from "@/components/OrielStat.vue";

type Drawn = { data: { datasets: Array<Record<string, unknown>> }; options: { scales: { y: Record<string, unknown> } } };

const hoisted = vi.hoisted(() => ({ configs: [] as Drawn[] }));

vi.mock("@/lib/chart", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/chart")>()),
    chartColorValue: (_element: Element, color: string | undefined) => `token:${color ?? "primary"}`,
    loadChart: () =>
        Promise.resolve(
            class {
                constructor(_canvas: unknown, config: Drawn) {
                    hoisted.configs.push(config);
                }

                destroy(): void {}
            },
        ),
}));

async function drawn(props: Record<string, unknown>): Promise<Drawn> {
    hoisted.configs.length = 0;
    mount(OrielStat, { props: { label: "Orders", value: "12", ...props } });
    await flushPromises();

    return hoisted.configs[0]!;
}

/** v5's stat sparkline (ADR-0161 member 3): gray unless coloured, a light fill, and a flat series drawn as a flat line. */
describe("a stat sparkline", () => {
    it("is gray when neither the stat nor its chart names a colour, as v5's is, and takes the stat's colour otherwise", async () => {
        expect((await drawn({ chart: [1, 3, 2] })).data.datasets[0]!.borderColor).toBe("token:gray");
        expect((await drawn({ chart: [1, 3, 2], color: "success" })).data.datasets[0]!.borderColor).toBe("token:success");
        expect((await drawn({ chart: [1, 3, 2], color: "success", chartColor: "danger" })).data.datasets[0]!.borderColor).toBe("token:danger");
    });

    it("fills under the line with a light tint of its colour, not the colour itself", async () => {
        const [dataset] = (await drawn({ chart: [1, 3, 2], color: "info" })).data.datasets;

        expect(dataset!.backgroundColor).not.toBe(dataset!.borderColor);
        expect(dataset!.backgroundColor).toBe("color-mix(in srgb, token:info 10%, transparent)");
    });

    it("draws a series that never changes as a line along the bottom, not a filled block, and leaves a varying one to scale itself", async () => {
        expect((await drawn({ chart: [0, 0, 0, 0] })).options.scales.y).toMatchObject({ display: false, min: 0, max: 1 });
        expect((await drawn({ chart: [0, 2, 1] })).options.scales.y).toEqual({ display: false });
    });
});
