import { existsSync } from "node:fs";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielBadge from "@/components/OrielBadge.vue";
import { describeWithFixtures, fixturesDir } from "./fixtures";

describe("@orielphp/vue3 smoke", () => {
    it("mounts OrielBadge and renders slot content", () => {
        const wrapper = mount(OrielBadge, {
            slots: { default: "Linked" },
        });

        expect(wrapper.text()).toBe("Linked");
        expect(wrapper.find('[data-slot="badge"]').exists()).toBe(true);
    });
});

describeWithFixtures("@orielphp/vue3 smoke", () => {
    it("finds the shared fixtures directory", () => {
        expect(existsSync(fixturesDir)).toBe(true);
    });
});
