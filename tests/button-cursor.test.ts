import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Filament v5's base layer gives an enabled button the pointer and a disabled one the default
// cursor. The rule ships in oriel.css's base layer; happy-dom does not cascade layers, so this
// proves what the selector matches, and the computed cursor is a browser proof.
const oriel = readFileSync(resolve(__dirname, "..", "styles/oriel.css"), "utf8");
const rule = /@layer base\s*\{\s*([^{]+)\{\s*cursor:\s*pointer;\s*\}/.exec(oriel);
const selector = rule?.[1]?.trim() ?? "";

function element(html: string): Element {
    const host = document.createElement("div");
    host.innerHTML = html;

    return host.firstElementChild!;
}

describe("button cursor", () => {
    it("ships one pointer rule in the base layer", () => {
        expect(selector).not.toBe("");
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
        expect(element(html).matches(selector)).toBe(true);
    });

    it.each([
        "<button disabled>Save</button>",
        '<div role="button" aria-disabled="true">Open</div>',
        '<div role="menuitem" data-disabled="">Edit</div>',
        '<div role="option" aria-disabled="true">First</div>',
        "<div>Text</div>",
        '<input type="text">',
    ])("leaves %s on its own cursor", (html) => {
        expect(element(html).matches(selector)).toBe(false);
    });
});
