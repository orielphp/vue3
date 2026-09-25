import { describe, expect, it } from "vitest";
import { isInteractiveDescendant } from "@/lib/rowNavigation";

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

    it("is true for a click on a listbox option rendered inside the row", () => {
        // The searchable editable cell (v5's searchableOptions) is the first
        // overlay whose list renders INSIDE the row rather than through a portal,
        // and a reka ComboboxItem is a div with a role rather than any element
        // this guard used to name. Without these two roles, choosing an option
        // committed the edit and then navigated away from the table.
        expect(isInteractiveDescendant(elementFromHtml('<div role="option">Grace Hopper</div>'))).toBe(true);
        expect(isInteractiveDescendant(elementFromHtml('<div role="listbox"></div>'))).toBe(true);

        // Nested, the way a real click lands: on the option's own text node's
        // parent rather than on the option element itself.
        const option = elementFromHtml('<div role="option"><span>Grace Hopper</span></div>');

        expect(isInteractiveDescendant(option.querySelector("span"))).toBe(true);
    });

    it("is true anywhere inside an editable cell, a decorative icon included", () => {
        const cell = elementFromHtml('<div data-oriel-editable-cell><div><input /><svg><path /></svg></div></div>');

        expect(isInteractiveDescendant(cell.querySelector("path"))).toBe(true);
        expect(isInteractiveDescendant(cell)).toBe(true);
    });

    it("is false for a non-Element event target", () => {
        expect(isInteractiveDescendant(window)).toBe(false);
    });
});
