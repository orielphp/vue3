import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { OrielNodeRenderer } from "@/index";
import { chartColorValue } from "@/lib/chart";
import { calloutSurface, modalIconClass, solidFillColor, surfaceColor, tagSurfaceClass, textColor, textColorClass } from "@/lib/colorVariant";
import { switchTrackStyle } from "@/lib/switchAppearance";
import { consoleSpies } from "./console-guard";

const root = document.documentElement;

function define(name: string): void {
    root.style.setProperty(`--color-${name}`, "rebeccapurple");
}

function boundRules(): string[] {
    return document.adoptedStyleSheets.flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText));
}

afterEach(() => {
    root.removeAttribute("style");
});

describe("a custom colour name whose token is defined", () => {
    it("draws a solid surface that reads the three bound tokens, on the default variant", () => {
        define("brand");

        const surface = surfaceColor("brand", "badge");

        expect(surface.variant).toBe("default");
        expect(surface.class).toContain("oriel-color-brand");
        expect(surface.class).toContain("bg-(color:--oriel-color)");
        expect(surface.class).toContain("text-(color:--oriel-color-foreground)");
    });

    it("binds the tokens in one rule per name, with the optional text token falling back to the surface token", () => {
        define("brand");
        surfaceColor("brand", "badge");
        textColor("brand", "text");

        const rules = boundRules().filter((css) => css.includes(".oriel-color-brand"));

        expect(rules).toHaveLength(1);
        expect(rules[0]).toContain("--oriel-color: var(--color-brand)");
        expect(rules[0]).toContain("--oriel-color-foreground: var(--color-brand-foreground");
        expect(rules[0]).toContain("--oriel-color-text: var(--color-brand-text, var(--color-brand))");
    });

    it("draws text and an outlined foreground from the text token", () => {
        define("brand-two");

        expect(textColor("brand-two", "text")).toContain("text-(color:--oriel-color-text)");
        expect(textColorClass("brand-two")).toContain("oriel-color-brand-two");
    });

    it("tints a callout, a modal icon and a navigation badge, and fills a tag chip", () => {
        define("brand");

        expect(calloutSurface("brand")).toContain("bg-(color:--oriel-color)/10 ring-(color:--oriel-color)/20");
        expect(modalIconClass("brand")).toContain("bg-(color:--oriel-color)/10");
        expect(modalIconClass("brand")).toContain("text-(color:--oriel-color-text)");
        expect(tagSurfaceClass("brand")).toContain("bg-(color:--oriel-color) text-(color:--oriel-color-foreground)");
    });

    it("counts as a solid badge fill, so a glyph of the same colour inherits", () => {
        define("brand");

        expect(solidFillColor("brand")).toBe("brand");
    });

    it("paints a toggle track from the token, with the default track as the fallback", () => {
        define("brand");

        expect(switchTrackStyle(true, { onColor: "brand" })).toEqual({ backgroundColor: "var(--color-brand, var(--color-primary))" });
        expect(switchTrackStyle(false, { offColor: "brand" })).toEqual({ backgroundColor: "var(--color-brand, var(--color-secondary))" });
    });

    it("reads the token for a chart", () => {
        define("brand");

        expect(chartColorValue(root, "brand")).toBe("rebeccapurple");
    });

    it("draws a badge and a callout through the renderer", () => {
        define("brand");

        const badge = mount(OrielNodeRenderer, { props: { node: { type: "badge", props: { label: "New", color: "brand" } } } });
        const callout = mount(OrielNodeRenderer, { props: { node: { type: "callout", props: { heading: "Heads up", color: "brand" } } } });

        expect(badge.find('[data-slot="badge"]').classes()).toContain("oriel-color-brand");
        expect(badge.find('[data-slot="badge"]').classes()).not.toContain("bg-primary");
        expect(callout.find('[data-slot="alert"]').classes()).toContain("oriel-color-brand");
    });
});

describe("a custom colour name whose token is missing", () => {
    it("falls back as an unknown name always did, and warns in development", () => {
        expect(surfaceColor("ghost", "badge")).toEqual({ variant: "default", class: "" });
        expect(textColor("ghost", "text")).toBe("");
        expect(calloutSurface("ghost")).toBe("");
        expect(tagSurfaceClass("ghost")).toBe(tagSurfaceClass(undefined));
        expect(switchTrackStyle(true, { onColor: "ghost" })).toBeUndefined();
        expect(chartColorValue(root, "ghost")).toBe("currentColor");
        expect(solidFillColor("ghost")).toBe("primary");

        expect(consoleSpies.warn).toHaveBeenCalled();
        expect(consoleSpies.warn.mock.calls[0]?.[0]).toBe('[oriel] Unsupported badge color "ghost"; using the default variant.');
        consoleSpies.warn.mockClear();
        expect(boundRules().some((css) => css.includes("ghost"))).toBe(false);
    });
});

describe("the name is a CSS property name on the wire, so only a strict pattern is accepted", () => {
    const hostile = [
        "Brand",
        "1brand",
        "-brand",
        "brand-",
        "brand--x",
        "brand_x",
        "bra nd",
        "brand\n",
        "brand;}body{display:none}",
        "brand)",
        "brand,red",
        "brand\\",
        "url(x)",
        "bränd",
        "",
        "__proto__",
    ];

    it.each(hostile)("treats %j as unknown even if a token of that name exists", (name) => {
        root.style.setProperty(`--color-${name}`, "red");
        const before = boundRules().length;

        expect(surfaceColor(name, "badge")).toEqual({ variant: "default", class: "" });
        expect(textColor(name, "text")).toBe("");
        expect(calloutSurface(name)).toBe("");
        expect(boundRules().length).toBe(before);
        consoleSpies.warn.mockClear();
    });

    it("positive control: a well formed name with a token is bound", () => {
        define("brand-x2");

        expect(surfaceColor("brand-x2", "badge").class).toContain("oriel-color-brand-x2");
        expect(boundRules().some((css) => css.includes(".oriel-color-brand-x2"))).toBe(true);
    });
});
