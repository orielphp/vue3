import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const text = (content: string): OrielNode => ({ type: "text", props: { content } });

function tabsWith(tabProps: Record<string, unknown>): OrielNode {
    return {
        type: "tabs",
        props: { label: "Settings", translations: { hasErrors: "Contains errors" } },
        children: [{ type: "tab", key: "one", props: { label: "One", ...tabProps }, children: [text("panel")] }],
    };
}

/** The classes of the grid a tab's content sits in. */
function panelGridClasses(node: OrielNode): string[] {
    const wrapper = mount(OrielNodeRenderer, { props: { node } });
    const grid = wrapper.find('[role="tabpanel"] .grid');

    expect(grid.exists()).toBe(true);

    return grid.classes();
}

describe("a tab's grid", () => {
    it("is one column when the wire names none, which is v5's default", () => {
        const classes = panelGridClasses(tabsWith({}));

        expect(classes).toContain("grid-cols-1");
        expect(classes.join(" ")).not.toContain("lg:grid-cols-2");
    });

    it("is the columns the wire names, so the one column default is not a ceiling", () => {
        expect(panelGridClasses(tabsWith({ columns: 2 }))).toContain("lg:grid-cols-2");
    });
});

function wizardWith(stepProps: Record<string, unknown>): OrielNode {
    return {
        type: "wizard",
        props: {
            translations: { next: "Next", previous: "Back", hasErrors: "Contains errors", stepProgress: "Step :current of :total", unavailable: "x", cancel: "Cancel" },
        },
        children: [{ type: "step", key: "details", props: { label: "Details", ...stepProps }, children: [text("panel")] }],
    };
}

describe("a wizard step's grid", () => {
    it("is one column when the wire names none, and the named columns when it does", () => {
        const bare = mount(OrielNodeRenderer, { props: { node: wizardWith({}) } }).find("[data-oriel-wizard-panel] .grid");
        const wide = mount(OrielNodeRenderer, { props: { node: wizardWith({ columns: 2 }) } }).find("[data-oriel-wizard-panel] .grid");

        expect(bare.exists()).toBe(true);
        expect(bare.classes()).toContain("grid-cols-1");
        expect(bare.classes().join(" ")).not.toContain("lg:grid-cols-2");
        expect(wide.classes()).toContain("lg:grid-cols-2");
    });
});
