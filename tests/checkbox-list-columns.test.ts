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
