import { Badge, badgeVariants } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "../src";
import { OrielBadge, OrielCard, OrielNodeRenderer } from "../src";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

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

    it("renders through the vendored Badge with its exact default-variant classes", () => {
        const wrapper = mount(OrielBadge, { slots: { default: "New" } });

        expect(wrapper.findComponent(Badge).exists()).toBe(true);
        expect(wrapper.find('[data-slot="badge"]').attributes("class")).toBe(cn(badgeVariants()));
    });

    it("lets the label inherit the badge variant foreground", () => {
        const node: OrielNode = {
            type: "badge",
            children: [textNode("label")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const label = wrapper.find('[data-slot="badge"] span');
        expect(label.text()).toBe("label");
        expect(label.classes()).toEqual([]);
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

    it("maps a supported color to a badge variant", () => {
        const danger = mount(OrielBadge, { props: { color: "danger" }, slots: { default: "Overdue" } });
        expect(danger.find('[data-slot="badge"]').attributes("class")).toContain("destructive");

        const gray = mount(OrielBadge, { props: { color: "gray" }, slots: { default: "Draft" } });
        expect(gray.find('[data-slot="badge"]').attributes("class")).toContain("secondary");
    });

    it("falls back to the default variant and warns on an unsupported color", () => {
        const wrapper = mount(OrielBadge, { props: { color: "success" }, slots: { default: "Done" } });

        expect(wrapper.find('[data-slot="badge"]').classes()).toContain("bg-primary");
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("success");
        spies.warn.mockClear();
    });
});

describe("OrielCard adapter", () => {
    it("wires wire slots.header to CardHeader and children to CardContent", () => {
        const wrapper = mount(OrielCard, {
            slots: { header: "<em>Head</em>", default: "<i>Body</i>" },
        });

        expect(wrapper.findComponent(Card).exists()).toBe(true);
        expect(wrapper.findComponent(CardHeader).exists()).toBe(true);
        expect(wrapper.findComponent(CardContent).exists()).toBe(true);

        const card = wrapper.find('[data-slot="card"]');
        expect(card.exists()).toBe(true);

        const header = card.find('[data-slot="card-header"]');
        expect(header.exists()).toBe(true);
        expect(header.find("em").text()).toBe("Head");

        const content = card.find('[data-slot="card-content"]');
        expect(content.exists()).toBe(true);
        expect(content.find("i").text()).toBe("Body");
    });

    it("stacks the children region vertically by default", () => {
        const wrapper = mount(OrielCard, { slots: { default: "<i>Body</i>" } });

        const content = wrapper.find('[data-slot="card-content"]');
        expect(content.classes()).toEqual(
            expect.arrayContaining(["flex", "flex-col", "gap-4"]),
        );
    });

    it("omits the header region when no header slot is provided", () => {
        const wrapper = mount(OrielCard, { slots: { default: "Body" } });

        expect(wrapper.find('[data-slot="card-header"]').exists()).toBe(false);
        expect(wrapper.findComponent(CardHeader).exists()).toBe(false);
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
