import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielRegionSkeleton from "@/components/region/OrielRegionSkeleton.vue";

describe("a lazy stat's placeholder", () => {
    it("keeps the room the stat's sparkline takes, so the stat landing moves nothing below it", () => {
        const withChart = mount(OrielRegionSkeleton, { props: { shape: "stat", lines: 2, chart: true, label: "Loading" } });
        const withoutChart = mount(OrielRegionSkeleton, { props: { shape: "stat", lines: 2, label: "Loading" } });

        expect(withChart.find('[data-slot="skeleton-chart"]').classes()).toEqual(expect.arrayContaining(["mt-3", "h-10"]));
        expect(withoutChart.find('[data-slot="skeleton-chart"]').exists()).toBe(false);
    });
});

describe("a lazy band's placeholder", () => {
    // The band's columns as the band's Grid lays its stats out, one skeleton each, so on a phone
    // four stats stack four high in the placeholder as they will once they land.
    it("draws one skeleton per widget on the band's own grid, announced once", () => {
        const band = mount(OrielRegionSkeleton, {
            props: {
                shape: "grid",
                columns: { md: 2, xl: 4 },
                items: [{ shape: "stat", lines: 3 }, { shape: "stat", lines: 2 }, { shape: "stat", lines: 2, chart: true }],
                label: "Loading",
            },
        });
        const grid = band.find('[data-slot="region-skeleton"]');

        expect(grid.classes()).toEqual(expect.arrayContaining(["grid", "gap-4", "grid-cols-1", "md:grid-cols-2", "xl:grid-cols-4"]));
        expect(grid.attributes("role")).toBe("status");
        expect(band.findAll('[data-slot="region-skeleton-item"]').map((item) => item.attributes("data-shape"))).toEqual(["stat", "stat", "stat"]);
        expect(band.findAll('[role="status"]')).toHaveLength(1);
        expect(band.findAll(".sr-only").map((label) => label.text())).toEqual(["Loading"]);
        expect(band.findAll('[data-slot="skeleton-chart"]')).toHaveLength(1);
    });

    it("lays a band out on two columns from lg when its grid sends none, the Grid default", () => {
        const band = mount(OrielRegionSkeleton, { props: { shape: "grid", items: [{ shape: "chart" }], label: "Loading" } });

        expect(band.find('[data-slot="region-skeleton"]').classes()).toEqual(expect.arrayContaining(["grid-cols-1", "lg:grid-cols-2"]));
    });
});
