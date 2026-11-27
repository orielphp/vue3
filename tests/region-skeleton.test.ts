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
