import { mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import { describeWithFixtures, loadFixture } from "./fixtures";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    const { defineComponent, h } = await import("vue");

    return { ...actual, Link: defineComponent({ props: { href: String }, setup: (props, { slots, attrs }) => () => h("a", { ...attrs, href: props.href }, slots.default?.()) }) };
});

installConsoleGuard();

/** v5's record sub navigation (core ADR-0167): three positions, the current page marked. */
describeWithFixtures("a record page's sub navigation", () => {
    it.each([
        ["nodes/sub-navigation.json", "start"],
        ["nodes/sub-navigation-top.json", "top"],
        ["nodes/sub-navigation-end.json", "end"],
    ])("draws %s at %s as a named nav of links beside or above the content", (fixture, position) => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>(fixture) } });
        const root = wrapper.find('[data-slot="sub-navigation"]');
        const links = wrapper.findAll('[data-slot="sub-navigation-item"]');

        expect(root.attributes("data-position")).toBe(position);
        expect(wrapper.find("nav").attributes("aria-label")).toBe("Record pages");
        expect(links.map((link) => [link.text(), link.attributes("href")])).toEqual([
            ["View", "/posts/1"],
            ["Edit", "/posts/1/edit"],
            ["Comments", "/posts/1/comments"],
        ]);
        expect(wrapper.find('[data-slot="sub-navigation-content"]').text()).toBe("The page's content.");
    });

    it("marks the current page, and only it, with aria-current", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/sub-navigation.json") } });

        expect(wrapper.findAll('[aria-current="page"]').map((link) => link.text())).toEqual(["Edit"]);
    });

    it("lays the end position's nav after the content from lg, and the top's above it", () => {
        const end = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/sub-navigation-end.json") } });
        const top = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/sub-navigation-top.json") } });

        expect(end.find("nav").classes()).toContain("lg:order-last");
        expect(top.find('[data-slot="sub-navigation"]').classes()).not.toContain("lg:flex-row");
    });
});
