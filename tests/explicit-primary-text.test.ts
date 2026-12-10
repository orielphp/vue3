import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { OrielNodeRenderer } from "@/index";
import { outlinedSurface, surfaceColor, textColor, textColorClass, textColorInheritingPrimary } from "@/lib/colorVariant";

// An explicit `primary` on text or a glyph draws the primary token; an unset colour inherits
// (ADR-0010 amendment 2026-12-10). A surface or an action keeps `primary` as its default look.

describe("the text resolvers", () => {
    it("draws text-primary for an explicit primary and nothing for an unset colour", () => {
        expect(textColor("primary", "text")).toBe("text-primary");
        expect(textColor(undefined, "text")).toBe("");
        expect(textColorClass("primary")).toBe("text-primary");
        expect(textColorClass(undefined)).toBe("");
    });

    it("keeps primary inheriting for an action, whose default look it is", () => {
        expect(textColorInheritingPrimary("primary", "action")).toBe("");
        expect(textColorInheritingPrimary(undefined, "action")).toBe("");
        expect(textColorInheritingPrimary("danger", "action")).toBe("text-destructive");
        expect(outlinedSurface("primary", surfaceColor("primary", "action")).class).toBe("");
        expect(outlinedSurface("danger", surfaceColor("danger", "action")).class).toBe("text-destructive");
    });
});

function render(node: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: node as never } });
}

describe("a text node", () => {
    it.each([
        ["primary", true],
        [undefined, false],
    ])("with color %s draws text-primary: %s", (color, drawn) => {
        const classes = render({ type: "text", props: { content: "Hello", ...(color === undefined ? {} : { color }) } }).get("span").classes();

        expect(classes.includes("text-primary")).toBe(drawn);
    });
});

describe("an icon node", () => {
    it.each([
        ["primary", true],
        [undefined, false],
    ])("with color %s draws text-primary: %s", (color, drawn) => {
        const classes = render({ type: "icon", props: { icon: "info", label: "Info", ...(color === undefined ? {} : { color }) } }).get("svg").classes();

        expect(classes.includes("text-primary")).toBe(drawn);
    });
});

describe("a stat", () => {
    it.each([
        ["description", "descriptionColor", '[data-slot="stat-description"]'],
        ["icon", "iconColor", '[data-slot="stat-icon"]'],
    ])("draws its %s in the primary token only when told so", (_name, prop, selector) => {
        const tile = (props: Record<string, unknown>) => render({ type: "stat", props: { label: "Turnover", value: "8%", description: "3 departed", icon: "circle-alert", ...props } });

        expect(tile({ [prop]: "primary" }).get(selector).classes()).toContain("text-primary");
        expect(tile({}).get(selector).classes()).not.toContain("text-primary");
    });
});

describe("a text column and an icon column", () => {
    const cell = (column: Record<string, unknown>, value: unknown) =>
        render({ type: "table", props: { id: "people", columns: [{ key: "name", label: "Name", ...column }], rows: [{ _key: "1", name: value }] } });

    it("draws text and its affix icon in the primary token for an explicit primary", () => {
        const wrapper = cell({ color: "primary", icon: "info", iconColor: "primary" }, "Ada");

        expect(wrapper.get('[data-slot="table-cell-text"]').classes()).toContain("text-primary");
        expect(wrapper.get('[data-slot="table-cell-text"] svg').classes()).toContain("text-primary");
    });

    it("inherits when the colour is unset", () => {
        const wrapper = cell({ icon: "info" }, "Ada");

        expect(wrapper.get('[data-slot="table-cell-text"]').classes()).not.toContain("text-primary");
        expect(wrapper.get('[data-slot="table-cell-text"] svg').classes()).not.toContain("text-primary");
    });

    it("draws an icon cell in the primary token for an explicit primary", () => {
        const wrapper = cell({ type: "icon" }, { icon: "info", color: "primary", label: "Info" });

        expect(wrapper.get("svg").classes()).toContain("text-primary");
    });

    it("keeps a badge's own foreground over an explicit primary", () => {
        const classes = cell({ badge: true, color: "primary" }, "Ada").get('[data-slot="badge"]').classes();

        expect(classes).toContain("bg-primary");
        expect(classes).not.toContain("text-primary");
    });
});

describe("a field", () => {
    const field = (props: Record<string, unknown>) => render({ type: "text-input", props: { name: "email", label: "Email", ...props } });

    it("draws its hint and affix icons in the primary token for an explicit primary", () => {
        const wrapper = field({ hint: "Required", hintColor: "primary", prefixIcon: "info", prefixIconColor: "primary" });

        expect(wrapper.get('[data-slot="field-hint"]').classes()).toContain("text-primary");
        expect(wrapper.get('[data-slot="affix-prefix-icon"]').classes()).toContain("text-primary");
    });

    it("keeps the muted hint and affix defaults when the colour is unset", () => {
        const wrapper = field({ hint: "Required", prefixIcon: "info" });

        expect(wrapper.get('[data-slot="field-hint"]').classes()).toContain("text-muted-foreground");
        expect(wrapper.get('[data-slot="affix-prefix-icon"]').classes()).not.toContain("text-primary");
    });
});
