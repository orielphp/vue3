import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "../src";
import { OrielBadge, OrielCard, OrielNodeRenderer } from "../src";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const textNode = (content: string): OrielNode => ({
    type: "text",
    props: { content },
});

describe("OrielBadge adapter", () => {
    it("renders the vendored badge default variant", () => {
        const wrapper = mount(OrielBadge, { slots: { default: "New" } });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.classes()).toContain("bg-primary");
        expect(badge.classes()).toContain("text-primary-foreground");
        expect(badge.text()).toBe("New");
    });

    it("does not leak unknown wire props onto the DOM", () => {
        const node: OrielNode = {
            type: "badge",
            props: { tone: "info" },
            children: [textNode("label")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.text()).toBe("label");
        expect(wrapper.html()).not.toContain("tone=");
    });
});

describe("OrielCard adapter", () => {
    it("wires wire slots.header to CardHeader and children to CardContent", () => {
        const wrapper = mount(OrielCard, {
            slots: { header: "<em>Head</em>", default: "<i>Body</i>" },
        });

        const card = wrapper.find('[data-slot="card"]');
        expect(card.exists()).toBe(true);

        const header = card.find('[data-slot="card-header"]');
        expect(header.attributes("data-oriel-region")).toBe("header");
        expect(header.find("em").text()).toBe("Head");

        expect(card.find('[data-slot="card-content"]').find("i").text()).toBe("Body");
    });

    it("omits the header region when no header slot is provided", () => {
        const wrapper = mount(OrielCard, { slots: { default: "Body" } });

        expect(wrapper.find('[data-slot="card-header"]').exists()).toBe(false);
        expect(wrapper.find('[data-oriel-region="header"]').exists()).toBe(false);
    });

    it("does not leak unknown wire props onto the DOM", () => {
        const node: OrielNode = {
            type: "card",
            props: { elevation: 3 },
            children: [textNode("body")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.text()).toBe("body");
        expect(wrapper.html()).not.toContain("elevation=");
    });
});
