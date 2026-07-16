import { describe, expect, it } from "vitest";
import { isInteractiveDescendant } from "../src/lib/rowNavigation";

function elementFromHtml(html: string): Element {
    const container = document.createElement("div");
    container.innerHTML = html;
    return container.firstElementChild!;
}

describe("isInteractiveDescendant", () => {
    it("is false for a plain cell click", () => {
        expect(isInteractiveDescendant(elementFromHtml("<td>Ada</td>"))).toBe(false);
    });

    it("is false for null", () => {
        expect(isInteractiveDescendant(null)).toBe(false);
    });

    it("is true for a click directly on a button", () => {
        expect(isInteractiveDescendant(elementFromHtml("<button>Open menu</button>"))).toBe(true);
    });

    it("is true for a click on an element nested inside a button, like the kebab's icon", () => {
        const button = elementFromHtml('<button><svg class="icon"><path /></svg></button>');
        const icon = button.querySelector("svg")!;

        expect(isInteractiveDescendant(icon)).toBe(true);
    });

    it("is true for a click on an anchor", () => {
        expect(isInteractiveDescendant(elementFromHtml('<a href="/x">Ada</a>'))).toBe(true);
    });

    it("is true for a click on a menu item", () => {
        expect(isInteractiveDescendant(elementFromHtml('<div role="menuitem">Deactivate</div>'))).toBe(true);
    });

    it("is true for a click on a form control", () => {
        expect(isInteractiveDescendant(elementFromHtml("<input />"))).toBe(true);
        expect(isInteractiveDescendant(elementFromHtml("<select></select>"))).toBe(true);
        expect(isInteractiveDescendant(elementFromHtml("<label>Pick one</label>"))).toBe(true);
    });

    it("is false for a non-Element event target", () => {
        expect(isInteractiveDescendant(window)).toBe(false);
    });
});
