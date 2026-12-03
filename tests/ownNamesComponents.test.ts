import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielContainerIcon from "@/components/layout/OrielContainerIcon.vue";
import OrielTableRowActions from "@/components/table/OrielTableRowActions.vue";
import OrielTableViewNotice from "@/components/table/OrielTableViewNotice.vue";
import OrielToggleButtons from "@/components/OrielToggleButtons.vue";
import { OrielNodeRenderer } from "@/index";
import { consoleSpies as spies } from "./console-guard";
import { makeStubFormContext, withForm } from "./oriel-form-context";

/**
 * The adapters' own class tables, read as ownNames.test.ts reads the lib ones: a wire name that is
 * an inherited member of Object draws what an unknown name draws.
 */
const INHERITED = ["constructor", "toString", "hasOwnProperty", "__proto__", "valueOf"];

const viaNode = (type: string, props: Record<string, unknown>) => mount(OrielNodeRenderer, { props: { node: { type, props } } }).html();

describe.each(INHERITED)("the inherited name %s in an adapter's class table", (name) => {
    it.each([
        ["a stat's weight", (n: string) => viaNode("stat", { label: "Turnover", value: "8%", weight: n })],
        ["a stat's size", (n: string) => viaNode("stat", { label: "Turnover", value: "8%", size: n })],
        ["an image's alignment", (n: string) => viaNode("image", { url: "/a.png", alt: "A", alignment: n })],
        ["a text's fontFamily", (n: string) => viaNode("text", { content: "Hello", fontFamily: n })],
        ["a container icon's colour", (n: string) => mount(OrielContainerIcon, { props: { icon: "circle-alert", color: n } }).html()],
        ["a saved view's unresolved family", (n: string) => mount(OrielTableViewNotice, { props: { savedViews: { active: "a", items: [{ key: "a", label: "A" }], unresolved: [n] }, tr: (key: string, fallback: string) => (typeof key === "string" ? fallback : String(key)) } as never }).text()],
        ["a table's record actions alignment", (n: string) => mount(OrielTableRowActions, { props: { actions: [], rowKey: "1", align: n } }).html()],
        ["a toggle buttons' size", (n: string) => mount(OrielToggleButtons, { props: { name: "s", label: "S", options: [{ value: "a", label: "A" }], size: n }, ...withForm(makeStubFormContext().context) }).html()],
    ])("%s draws what an unknown name draws", (_site, render) => {
        const drawn = render(name);

        // A name the site prints (a family in a notice) is the one thing allowed to differ.
        expect(drawn).toBe(render("zzz-unknown").replaceAll("zzz-unknown", name));
        expect(drawn).not.toContain("native code");
        spies.warn.mockClear();
    });
});

describe.each(INHERITED)("the inherited name %s as a dropdown width", (name) => {
    it("sizes the menu to its content, as an unknown width does", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "action-group", props: { label: "More", dropdownWidth: name }, children: [{ type: "action", props: { label: "Save", action: "/x" } }] } },
            attachTo: document.body,
        });

        await wrapper.get('[data-slot="dropdown-menu-trigger"]').trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        const panel = document.querySelector('[data-slot="dropdown-menu-content"]');
        expect(panel?.className).toContain("w-auto");
        spies.warn.mockClear();
        wrapper.unmount();
    });
});
