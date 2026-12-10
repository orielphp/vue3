import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { OrielNodeRenderer } from "@/index";

// On a solid badge, a glyph or text whose colour equals the badge's own fill inherits the badge's
// foreground (ADR-0010 amendment 2026-12-10): text-primary on bg-primary would draw the fill on itself.

function render(node: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: node as never } });
}

const badge = (color: string | undefined, child: Record<string, unknown>) =>
    render({ type: "badge", props: color === undefined ? {} : { color }, children: [child] });

describe("an icon column or text affix inside a badge", () => {
    const cell = (color: string | undefined, iconColor: string) =>
        render({
            type: "table",
            props: {
                id: "people",
                columns: [{ key: "name", label: "Name", badge: true, icon: "info", iconColor, ...(color === undefined ? {} : { color }) }],
                rows: [{ _key: "1", name: "Ada" }],
            },
        }).get('[data-slot="badge"] svg');

    it.each([
        ["primary", "primary"],
        [undefined, "primary"],
        ["success", "success"],
    ])("draws no glyph colour of the badge's own fill: badge %s, icon %s", (color, iconColor) => {
        expect(cell(color, iconColor).classes().join(" ")).not.toMatch(/text-(primary|success)/);
    });

    it("keeps a glyph colour that differs from the fill", () => {
        expect(cell("primary", "danger").classes()).toContain("text-destructive");
    });
});

describe("a text and an icon child of a badge", () => {
    it.each([
        ["primary", "text-primary"],
        [undefined, "text-primary"],
        ["success", "text-success"],
        ["info", "text-info"],
    ])("inherit the foreground when their colour is the fill: badge %s", (color, cls) => {
        const fill = color === undefined ? "primary" : color;
        const text = badge(color, { type: "text", props: { content: "New", color: fill } });
        const icon = badge(color, { type: "icon", props: { icon: "info", label: "Info", color: fill } });

        expect(text.get('[data-slot="badge"] > span').classes()).not.toContain(cls);
        expect(icon.get("svg").classes()).not.toContain(cls);
    });

    it("keep a colour that is not the fill, and a danger badge's own colour", () => {
        expect(badge("primary", { type: "text", props: { content: "New", color: "warning" } }).html()).toContain("text-warning-text");
        expect(badge("primary", { type: "icon", props: { icon: "info", label: "Info", color: "danger" } }).get("svg").classes()).toContain("text-destructive");
    });

    it("still draw an explicit primary outside a badge", () => {
        expect(render({ type: "icon", props: { icon: "info", label: "Info", color: "primary" } }).get("svg").classes()).toContain("text-primary");
    });
});
