import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielEditorToolbar from "@/components/editor/OrielEditorToolbar.vue";

describe("the editor toolbar's groups", () => {
    // v5 wraps whole groups (.fi-fo-rich-editor-toolbar-group is a flex of its own), so a narrow
    // toolbar never strands one button of a group on the next line.
    it("draws each group's buttons in a box of their own that does not wrap", () => {
        const wrapper = mount(OrielEditorToolbar, {
            props: {
                groups: [["bold", "italic"], ["undo", "redo"]],
                icons: {},
                labels: { bold: "Bold", italic: "Italic", undo: "Undo", redo: "Redo" },
                toolbarLabel: "Formatting",
            },
        });

        const parent = (label: string): HTMLElement => wrapper.get(`button[aria-label="${label}"]`).element.parentElement as HTMLElement;

        expect(parent("Undo")).toBe(parent("Redo"));
        expect(parent("Bold")).toBe(parent("Italic"));
        expect(parent("Undo")).not.toBe(parent("Bold"));
        expect(parent("Undo").className).not.toContain("flex-wrap");
        expect(parent("Undo").parentElement?.getAttribute("role")).toBe("toolbar");
    });
});
