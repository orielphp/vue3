import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielEnvelope, OrielNode } from "../src";
import { OrielNodeRenderer, OrielRenderer } from "../src";
import { installConsoleGuard } from "./console-guard";
import { fixtureFiles, loadFixture } from "./fixtures";

installConsoleGuard();

/**
 * One rendering assertion per fixture, keyed by path relative to the
 * fixtures dir. The coverage guard below fails when a fixture has no
 * entry here.
 */
const fixtureAssertions: Record<string, () => void> = {
    "nodes/heading.json": () => {
        const node = loadFixture<OrielNode>("nodes/heading.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const heading = wrapper.find("h1");
        expect(heading.exists()).toBe(true);
        expect(heading.text()).toBe("Oriel link check");
        expect(wrapper.find("h2").exists()).toBe(false);
    },

    "nodes/badge.json": () => {
        const node = loadFixture<OrielNode>("nodes/badge.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.element.tagName).toBe("SPAN");
        expect(wrapper.classes()).toContain("rounded-full");
        expect(wrapper.text()).toBe("Rendered by @oriel/vue3");
    },

    "pages/basic-page.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/basic-page.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        const stack = wrapper.element as HTMLElement;
        expect(stack.style.gap).toBe("1.5rem");

        const headerHeading = wrapper.find('[data-oriel-region="header"] h1');
        expect(headerHeading.exists()).toBe(true);
        expect(headerHeading.text()).toBe("Oriel link check");

        expect(wrapper.text()).toContain("Core (oriel/oriel): dev-main");
        expect(wrapper.text()).toContain("Renderer (@oriel/vue3): 0.0.0");

        const badge = wrapper.find("span.rounded-full");
        expect(badge.exists()).toBe(true);
        expect(badge.text()).toBe("Rendered by @oriel/vue3");

        const vnodeKeys = wrapper
            .findAllComponents(OrielNodeRenderer)
            .map((child) => child.vm.$.vnode.key)
            .filter((key) => key != null);
        expect(vnodeKeys).toContain("core-version");
        expect(vnodeKeys).toContain("renderer-version");
    },
};

describe("fixture rendering", () => {
    for (const [fixture, assertion] of Object.entries(fixtureAssertions)) {
        it(`renders ${fixture}`, assertion);
    }

    it("has a rendering test for every fixture", () => {
        const missing = fixtureFiles().filter(
            (fixture) => !(fixture in fixtureAssertions),
        );

        expect(missing, "fixtures without a rendering test").toEqual([]);
    });
});
