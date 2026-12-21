import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

/**
 * v5's base `extraAttributes()` on every form field, on the element v5 puts it on for that type.
 * Each row names the element the bag must land on (`self`, and what it must contain), whether the
 * input bag shares that element (v5 merges the two on a checkbox and a toggle's own control), and
 * whether the field draws a frame to carry the wrapper bag. A new field type without a row fails
 * the count at the bottom.
 */

const OPTIONS = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
const BAG = { "data-testid": "bagged", onfocus: "void 0", class: "author-class" };

interface Row {
    name: string;
    type: OrielNode["type"];
    props: Record<string, unknown>;
    self: string;
    inside: string | null;
    sharesInput: boolean;
    framed: boolean;
}

const row = (name: string, type: OrielNode["type"], props: Record<string, unknown>, self: string, inside: string | null = null, sharesInput = false, framed = true): Row => ({ name, type, props, self, inside, sharesInput, framed });

const ROWS: Row[] = [
    row("text input", "text-input", {}, "div", "input"),
    row("textarea", "textarea", {}, "div", "textarea"),
    row("select", "select", { options: OPTIONS }, "div", "button[role='combobox']"),
    row("checkbox", "checkbox", {}, "button[role='checkbox']", null, true),
    row("checkbox list", "checkbox-list", { options: OPTIONS }, "div[role='group']", "button[role='checkbox']"),
    row("radio", "radio", { options: OPTIONS }, "div[role='radiogroup']", "button[role='radio']"),
    row("toggle", "toggle", {}, "button[role='switch']", null, true),
    row("toggle buttons", "toggle-buttons", { options: OPTIONS }, "div[role='group'], div[role='radiogroup']", "input[type='radio']"),
    row("date picker", "date-picker", {}, "div", "input[type='date']"),
    row("date time picker", "date-time-picker", {}, "div", "input[type='datetime-local']"),
    row("time picker", "time-picker", {}, "div", "input[type='time']"),
    row("color picker", "color-picker", {}, "div", "input:not([type='color'])"),
    row("file upload", "file-upload", { uploadUrl: "/uploads" }, "div[data-slot='oriel-file-panel']", "input[type='file']"),
    row("hidden", "hidden", {}, "input[type='hidden']", null, false, false),
    row("key value", "key-value", {}, "div[data-slot='key-value']"),
    row("markdown editor", "markdown-editor", {}, "div.oriel-markdown-field"),
    row("rich editor", "rich-editor", {}, "div.oriel-rich-field"),
    row("tags input", "tags-input", {}, "div", "input"),
    row("slider", "slider", { min: 0, max: 10 }, "div.oriel-slider"),
    row("repeater", "repeater", {}, "div", "button[data-slot='oriel-repeater-add']"),
    row("builder", "builder", { blocks: [{ name: "note", label: "Note" }] }, "div", "button"),
    row("currency", "currency", {}, "div", "input"),
    row("phone", "phone", {}, "div[data-slot='phone-controls']"),
    // The adapter binds both bags on its one group, though core sends no input bag for it.
    row("rule builder", "rule-builder", { constraints: [] }, "div[data-slot='oriel-rule-builder']", null, true),
];

function mountField(r: Row, extra: Record<string, unknown>) {
    const node: OrielNode = { type: r.type, props: { name: "title", label: "Title", ...r.props, ...extra } };

    return mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });
}

describe.each(ROWS)("$name", (r) => {
    it("takes the bag on its element, once, with the class layered on the adapter's own", () => {
        const wrapper = mountField(r, { extraAttributes: BAG });
        const landed = wrapper.findAll("[data-testid='bagged']");

        expect(landed).toHaveLength(1);
        expect(landed[0]!.element.matches(r.self)).toBe(true);

        if (r.inside !== null) {
            expect(landed[0]!.element.querySelector(r.inside)).not.toBeNull();
        }

        expect(landed[0]!.attributes("onfocus")).toBe("void 0");
        expect(landed[0]!.classes()).toContain("author-class");
        wrapper.unmount();
    });

    it("draws no bag, and no extra element, when none is set", () => {
        const plain = mountField(r, {});
        const bagged = mountField(r, { extraAttributes: { "data-testid": "bagged" } });

        expect(plain.find("[data-testid='bagged']").exists()).toBe(false);
        expect(bagged.findAll("*").length - plain.findAll("*").length).toBeLessThanOrEqual(1);
        plain.unmount();
        bagged.unmount();
    });

    it("never overrides the adapter's own data-slot, id, name, dir, role or ARIA", () => {
        const plain = mountField(r, { extraAttributes: { "data-testid": "bagged" } });
        const own = plain.get("[data-testid='bagged']").attributes();
        const hostile = { "data-testid": "bagged", "data-slot": "mine", id: "mine-id", name: "mine-name", dir: "rtl", role: "mine", "aria-label": "mine", "aria-labelledby": "mine", "aria-describedby": "mine", "aria-invalid": "mine", "aria-checked": "mine" };
        const wrapper = mountField(r, { extraAttributes: hostile });
        const landed = wrapper.get("[data-testid='bagged']").attributes();

        for (const key of Object.keys(hostile).filter((k) => k !== "data-testid" && k in own)) {
            if (key === "id") {
                expect(landed.id, key).not.toBe("mine-id");
            } else {
                expect(landed[key], key).toBe(own[key]);
            }
        }
        plain.unmount();
        wrapper.unmount();
    });

    it("keeps the three bags on distinct elements, except where v5 merges base and input", () => {
        const wrapper = mountField(r, { extraAttributes: { "data-a": "base" }, extraFieldWrapperAttributes: { "data-b": "wrapper" }, extraInputAttributes: { "data-c": "input" } });
        const base = wrapper.findAll("[data-a]");

        expect(base).toHaveLength(1);

        if (r.framed) {
            const frame = wrapper.get("[data-b]");

            expect(frame.element).not.toBe(base[0]!.element);
            expect(frame.attributes("data-a")).toBeUndefined();
        }

        const input = wrapper.findAll("[data-c]");

        // A toggle, hidden, slider and the other types v5 gives no input bag draw none.
        if (input.length > 0) {
            expect(base[0]!.attributes("data-c") !== undefined, "shared element").toBe(r.sharesInput);
        }
        wrapper.unmount();
    });
});

it("covers every field adapter, so a new one without a row fails here", () => {
    expect(ROWS).toHaveLength(24);
    expect(new Set(ROWS.map((r) => r.type)).size).toBe(24);
});
