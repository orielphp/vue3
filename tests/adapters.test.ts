import { Badge, badgeVariants } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielText from "@/components/OrielText.vue";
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

    it("maps an extended-palette color to a solid surface override", () => {
        const wrapper = mount(OrielBadge, { props: { color: "success" }, slots: { default: "Done" } });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.classes()).toContain("bg-success");
        expect(badge.classes()).toContain("text-success-foreground");
        expect(badge.classes()).not.toContain("bg-primary");
    });

    it("falls back to the default variant and warns on an unknown color", () => {
        const wrapper = mount(OrielBadge, { props: { color: "chartreuse" }, slots: { default: "Done" } });

        expect(wrapper.find('[data-slot="badge"]').classes()).toContain("bg-primary");
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("chartreuse");
        spies.warn.mockClear();
    });
});

describe("OrielText adapter", () => {
    it("inherits color by default so a badge label takes the variant foreground", () => {
        const wrapper = mount(OrielText, { props: { content: "plain" } });

        const span = wrapper.find("span");
        expect(span.text()).toBe("plain");
        expect(span.classes()).toEqual([]);
    });

    it("maps a wire color to a foreground utility", () => {
        const gray = mount(OrielText, { props: { content: "muted", color: "gray" } });
        expect(gray.find("span").classes()).toContain("text-muted-foreground");

        const danger = mount(OrielText, { props: { content: "bad", color: "danger" } });
        expect(danger.find("span").classes()).toContain("text-destructive");

        const success = mount(OrielText, { props: { content: "ok", color: "success" } });
        expect(success.find("span").classes()).toContain("text-success");
    });

    it("inherits and warns on an unknown color", () => {
        const wrapper = mount(OrielText, { props: { content: "x", color: "chartreuse" } });

        expect(wrapper.find("span").classes()).toEqual([]);
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("chartreuse");
        spies.warn.mockClear();
    });
});

describe("OrielSection adapter", () => {
    const sectionNode = (extra: Partial<OrielNode> = {}): OrielNode => ({
        type: "section",
        props: { heading: "Billing" },
        children: [textNode("body")],
        ...extra,
    });

    it("renders the heading as an h2 in the card header and children in the content grid", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: sectionNode() } });

        expect(wrapper.findComponent(Card).exists()).toBe(true);
        expect(wrapper.findComponent(CardHeader).exists()).toBe(true);
        expect(wrapper.findComponent(CardContent).exists()).toBe(true);

        const header = wrapper.find('[data-slot="card-header"]');
        expect(header.find("h2").text()).toBe("Billing");

        const content = wrapper.find('[data-slot="card-content"]');
        expect(content.text()).toBe("body");
    });

    it("stacks the content in a single-column grid by default", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: sectionNode() } });

        const region = wrapper.find('[data-slot="card-content"]').find(".grid");
        expect(region.classes()).toEqual(expect.arrayContaining(["grid", "gap-4", "grid-cols-1"]));
    });

    it("renders a description under the heading", () => {
        const node = sectionNode({ props: { heading: "Billing", description: "Invoices and receipts" } });
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="card-description"]').text()).toBe("Invoices and receipts");
    });

    it("omits the header region without a heading or description", () => {
        const node = sectionNode({ props: {} });
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="card-header"]').exists()).toBe(false);
        expect(wrapper.findComponent(CardHeader).exists()).toBe(false);
    });

    it("does not leak unknown wire props onto the DOM", () => {
        const node: OrielNode = {
            type: "section",
            props: { elevation: 3 },
            children: [textNode("body")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.text()).toBe("body");
        expect(wrapper.html()).not.toContain("elevation=");
    });
});
