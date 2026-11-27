import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { OrielNodeRenderer } from "@/index";

// v5's Stat::color() reaches the description (getDescriptionColor() falls back to it) and the
// sparkline (getChartColor() does), never the value or the corner icon (stat.blade.php). The
// sparkline's fallback is pinned in stat-sparkline.test.ts.
function tile(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: { type: "stat", props: { label: "Turnover", value: "8%", description: "3 departed", icon: "circle-alert", ...props } } } });
}

describe("a stat's colour", () => {
    it("tints the description, and neither the value nor the icon", () => {
        const wrapper = tile({ color: "danger" });

        expect(wrapper.get('[data-slot="stat-description"]').classes()).toContain("text-destructive");
        expect(wrapper.get('[data-slot="stat-value"]').classes()).not.toContain("text-destructive");
        expect(wrapper.get('[data-slot="stat-icon"]').classes()).not.toContain("text-destructive");
    });

    it("yields to descriptionColor() and iconColor() (positive controls)", () => {
        const wrapper = tile({ color: "danger", descriptionColor: "success", iconColor: "warning" });

        expect(wrapper.get('[data-slot="stat-description"]').classes()).toContain("text-success");
        expect(wrapper.get('[data-slot="stat-icon"]').classes()).toContain("text-warning-text");
    });
});
