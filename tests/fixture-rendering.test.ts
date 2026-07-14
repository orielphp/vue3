import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

// The form fixtures mount OrielForm, which builds an Inertia form; stub it
// so fixture rendering stays hermetic (no Inertia app, no network).
vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) =>
            makeStubForm(method, url, data),
    };
});

import type { OrielEnvelope, OrielNode } from "../src";
import { OrielNodeRenderer, OrielRenderer } from "../src";
import { installConsoleGuard } from "./console-guard";
import { fixtureFiles, loadFixture } from "./fixtures";

const spies = installConsoleGuard();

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

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.classes()).toContain("bg-primary");
        expect(badge.classes()).toContain("text-primary-foreground");
        expect(badge.text()).toBe("Rendered by @oriel/vue3");
    },

    "pages/basic-page.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/basic-page.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        const stack = wrapper.element as HTMLElement;
        expect(stack.style.gap).toBe("1.5rem");

        const card = wrapper.find('[data-slot="card"]');
        expect(card.exists()).toBe(true);
        expect(card.classes()).toContain("bg-card");

        const header = wrapper.find('[data-slot="card-header"]');
        expect(header.exists()).toBe(true);
        expect(header.find("h1").text()).toBe("Oriel link check");

        const content = wrapper.find('[data-slot="card-content"]');
        expect(content.classes()).toEqual(
            expect.arrayContaining(["flex", "flex-col", "gap-4"]),
        );
        expect(content.text()).toContain("Core (oriel/oriel): dev-main");
        expect(content.text()).toContain("Renderer (@oriel/vue3): 0.0.0");

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.text()).toBe("Rendered by @oriel/vue3");

        const vnodeKeys = wrapper
            .findAllComponents(OrielNodeRenderer)
            .map((child) => child.vm.$.vnode.key)
            .filter((key) => key != null);
        expect(vnodeKeys).toContain("core-version");
        expect(vnodeKeys).toContain("renderer-version");
    },

    "nodes/text-input.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-input.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const input = wrapper.find('[data-slot="input"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("placeholder")).toBe("you@example.com");

        const label = wrapper.find('[data-slot="field-label"]');
        expect(label.text()).toContain("Email address");
        expect(label.text()).toContain("*");
        expect(wrapper.find('[data-slot="field-description"]').text()).toBe("We never share your email.");
    },

    "nodes/textarea.json": () => {
        const node = loadFixture<OrielNode>("nodes/textarea.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const textarea = wrapper.find('[data-slot="textarea"]');
        expect(textarea.exists()).toBe(true);
        expect(textarea.attributes("rows")).toBe("6");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Message");
    },

    "nodes/checkbox.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const checkbox = wrapper.find('[data-slot="checkbox"]');
        expect(checkbox.exists()).toBe(true);
        expect(checkbox.attributes("aria-checked")).toBe("true");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Subscribe to the newsletter");
    },

    "nodes/form.json": () => {
        const node = loadFixture<OrielNode>("nodes/form.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('[data-slot="button"]').text()).toBe("Subscribe");
        expect(wrapper.find('[data-slot="input"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="checkbox"]').exists()).toBe(true);
    },

    "nodes/select.json": () => {
        const node = loadFixture<OrielNode>("nodes/select.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Country");
    },

    "nodes/toggle.json": () => {
        // The toggle renderer is deferred (ADR-0006). Until it ships, a toggle
        // node renders the ADR-0002 unknown-type fallback.
        const node = loadFixture<OrielNode>("nodes/toggle.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-oriel-unknown-type="toggle"]').exists()).toBe(true);
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("toggle");
        spies.warn.mockClear();
    },

    "pages/contact-form.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/contact-form.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find('[data-slot="card-header"]').find("h1").text()).toBe("Contact us");
        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('[data-slot="button"]').text()).toBe("Send message");
        expect(wrapper.findAll('[data-slot="input"]')).toHaveLength(2);
        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="textarea"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="checkbox"]').exists()).toBe(true);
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
