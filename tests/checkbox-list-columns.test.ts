import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";

// v5's per breakpoint columns under gridDirection('row'): Grid's own classes (ADR-0164).
describe("a checkbox list's per breakpoint columns", () => {
    it("lays the options across rows with Grid's classes under gridDirection row", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "checkbox-list", props: { name: "channels", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], columns: { sm: 2, lg: 4 }, gridDirection: "row" } } },
        });
        const group = wrapper.find('[data-slot="checkbox-list-option"]').element.parentElement!;

        expect([...group.classList]).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-4"]));
        expect([...group.classList]).not.toContain("columns-1");
    });
});

// v5's columns(3) is ['lg' => 3] (Schemas\Concerns\HasColumns), so a bare count applies from lg
// and the options stack below it (ADR-0163 amendment 13).
describe("a checkbox list's bare column count", () => {
    const group = (props: Record<string, unknown>) =>
        mount(OrielNodeRenderer, {
            props: { node: { type: "checkbox-list", props: { name: "channels", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], ...props } } },
        }).find('[data-slot="checkbox-list-option"]').element.parentElement!;

    it("applies from lg when the options flow down each column", () => {
        const list = group({ columns: 3 });

        expect([...list.classList]).toEqual(expect.arrayContaining(["columns-1", "lg:columns-3"]));
        expect(list.getAttribute("style") ?? "").not.toContain("column-count");
    });

    it("applies from lg across rows", () => {
        expect([...group({ columns: 3, gridDirection: "row" }).classList]).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "lg:grid-cols-3"]));
    });

    it("draws one column for a count of one (positive control)", () => {
        expect([...group({ columns: 1 }).classList]).not.toContain("lg:columns-1");
    });
});
