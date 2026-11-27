import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Filament v5's base layer gives an enabled button the pointer and a disabled one the default
// cursor. The rule ships in oriel.css's base layer. The vendored menu items and select options
// carry a cursor-default utility, which beats the base layer, so their rule is unlayered (a rule
// at the top level, not indented inside an @layer block). happy-dom does not cascade layers, so
// this proves what the selectors match and where they sit; the computed cursor is a browser proof.
const oriel = readFileSync(resolve(__dirname, "..", "styles/oriel.css"), "utf8");
const rule = /@layer base\s*\{\s*([^{]+)\{\s*cursor:\s*pointer;\s*\}/.exec(oriel);
const unlayered = /^(:is\([^{]+)\{\s*cursor:\s*pointer;\s*\}/m.exec(oriel);
const baseSelector = rule?.[1]?.trim() ?? "";
const itemSelector = unlayered?.[1]?.trim() ?? "";
const matches = (target: Element) => [baseSelector, itemSelector].some((selector) => selector !== "" && target.matches(selector));

function element(html: string): Element {
    const host = document.createElement("div");
    host.innerHTML = html;

    return host.firstElementChild!;
}

describe("button cursor", () => {
    it("ships one pointer rule in the base layer and one unlayered for menu items and options", () => {
        expect(baseSelector).not.toBe("");
        expect(itemSelector).not.toBe("");
    });

    it.each([
        '<div role="menuitem" class="cursor-default">Edit</div>',
        '<div role="menuitemcheckbox" class="cursor-default">Pin</div>',
        '<div role="menuitemradio" class="cursor-default">Large</div>',
        '<div role="option" class="cursor-default">First</div>',
    ])("gives %s the pointer from the unlayered rule, which beats its cursor-default utility", (html) => {
        expect(element(html).matches(itemSelector)).toBe(true);
    });

    it.each([
        "<button>Save</button>",
        '<div role="button">Open</div>',
        '<button role="tab">Details</button>',
        '<button role="switch"></button>',
        '<button role="checkbox"></button>',
        '<button role="radio"></button>',
        '<div role="menuitem">Edit</div>',
        '<div role="menuitemcheckbox">Pin</div>',
        '<div role="menuitemradio">Large</div>',
        '<div role="option">First</div>',
    ])("gives %s the pointer", (html) => {
        expect(matches(element(html))).toBe(true);
    });

    it.each([
        "<button disabled>Save</button>",
        '<div role="button" aria-disabled="true">Open</div>',
        '<div role="menuitem" data-disabled="">Edit</div>',
        '<div role="option" aria-disabled="true">First</div>',
        '<div role="option" data-disabled="">First</div>',
        '<div role="menuitemradio" aria-disabled="true">Large</div>',
        "<div>Text</div>",
        '<input type="text">',
    ])("leaves %s on its own cursor", (html) => {
        expect(matches(element(html))).toBe(false);
    });
});
