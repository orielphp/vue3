import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { formatMasked } from "@/lib/mask";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";

// v5's mask() is Alpine's x-mask: 9 a digit, a a letter, * a letter or digit, anything else a
// literal the mask writes itself (ADR-0164).
describe("formatMasked", () => {
    it("fits typed text to the pattern, writing its literals and dropping what does not fit", () => {
        expect(formatMasked("(999) 999-9999", "5551234567")).toBe("(555) 123-4567");
        expect(formatMasked("(999) 999-9999", "555")).toBe("(555) ");
        expect(formatMasked("aa-999", "ab123x")).toBe("ab-123");
        expect(formatMasked("aa-999", "12ab")).toBe("ab-12");
        expect(formatMasked("***-***", "a1b2c3d4")).toBe("a1b-2c3");
        expect(formatMasked("99/99", "12/3")).toBe("12/3");
        expect(formatMasked("99/99", "")).toBe("");
        expect(formatMasked("99-99", "9090")).toBe("90-90");
    });
});

describe("a masked text input", () => {
    it("shapes what is typed and holds the masked text as its value, which is what it submits", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "text-input", props: { name: "phone", mask: "(999) 999-9999", inputType: "tel" } } } });
        const input = wrapper.find("input");

        await input.setValue("5551234567");

        expect((input.element as HTMLInputElement).value).toBe("(555) 123-4567");
        expect(input.attributes("type")).toBe("text");

        await input.setValue("(555) 123-456x");

        expect((input.element as HTMLInputElement).value).toBe("(555) 123-456");
    });

    it("lets a single deleted character stand, so a trailing literal can be erased, as Alpine's does", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "text-input", props: { name: "phone", mask: "(999) 999-9999" } } } });
        const input = wrapper.find("input");

        await input.setValue("555");
        expect((input.element as HTMLInputElement).value).toBe("(555) ");

        await input.setValue("(555)");
        expect((input.element as HTMLInputElement).value).toBe("(555)");
    });
});
