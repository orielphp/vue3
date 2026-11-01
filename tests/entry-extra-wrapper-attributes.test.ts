import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import { describeWithFixtures, loadFixture } from "./fixtures";

// Entry side only: `extraEntryWrapperAttributes()` is a raw author attribute bag (no filtering,
// escaping or allow-listing) that lands on the entry's wrapper and never on the value markup. Six
// leaf entries forward it to `OrielEntryFrame`'s `<dl>`; `OrielRepeatableEntry` has no frame and
// binds it on its own root, covered below.

describeWithFixtures("extraEntryWrapperAttributes reaches the wrapper", () => {
    installConsoleGuard();

    it("lands on the leaf frame's <dl>, from the real fixture", () => {
        const node = loadFixture<OrielNode>("nodes/extra-attributes-entry.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry"]').attributes("data-testid")).toBe("reference-entry");
        // Positive control: the value itself still renders untouched.
        expect(wrapper.text()).toContain("PRJ-1042");
    });
});

describe("extraEntryWrapperAttributes reaches the wrapper", () => {
    installConsoleGuard();

    it("lands on the wrapper for a second, differently-shaped entry (icon-entry)", () => {
        const node: OrielNode = {
            type: "icon-entry",
            props: {
                label: "Status",
                value: { icon: "check", label: "Active" },
                extraEntryWrapperAttributes: { "data-testid": "status-icon" },
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry"]').attributes("data-testid")).toBe("status-icon");
    });

    it("never reaches the value markup, only the wrapper (text-entry)", () => {
        const node: OrielNode = {
            type: "text-entry",
            props: { label: "Reference", value: "PRJ-1042", extraEntryWrapperAttributes: { "data-testid": "reference-entry" } },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry-value"]').attributes("data-testid")).toBeUndefined();
    });

    it("never reaches the v-html sink on code-entry, only the wrapper", () => {
        const node: OrielNode = {
            type: "code-entry",
            props: {
                label: "Snippet",
                value: { code: "x = 1;", html: "<pre>x = 1;</pre>" },
                extraEntryWrapperAttributes: { "data-testid": "snippet-wrapper" },
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry"]').attributes("data-testid")).toBe("snippet-wrapper");
        // The v-html container is a sibling inside the <dd>, not the <dl>: the
        // bag must not have spread onto it too.
        expect(wrapper.find('[data-slot="code-entry"]').attributes("data-testid")).toBeUndefined();
        expect(wrapper.find('[data-slot="code-entry"]').html()).toContain("x = 1;");
    });

    it("an absent bag changes nothing: the wrapper carries only data-slot", () => {
        const node: OrielNode = { type: "text-entry", props: { label: "Reference", value: "PRJ-1042" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry"]').attributes()).toEqual({ "data-slot": "entry" });
    });

    it("lets the author's key win on a collision, class concatenating, everything RAW", () => {
        const node: OrielNode = {
            type: "text-entry",
            props: {
                label: "Reference",
                value: "PRJ-1042",
                extraEntryWrapperAttributes: {
                    "data-slot": "hijacked",
                    class: "authored-class",
                    onclick: "doSomething()",
                },
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        // The one collision rule: the author's key wins. The frame, a plain <dl>, could win for
        // free, but takes the rule the field wrapper is forced into so all five landing points
        // answer alike.
        const dl = wrapper.find('[data-slot="hijacked"]');

        expect(dl.exists()).toBe(true);
        expect(wrapper.find('[data-slot="entry"]').exists()).toBe(false);
        // class is the exception and concatenates, proven on the field wrapper
        // in tests/field-extra-attributes.test.ts, which has a class of its own
        // to concatenate WITH. This <dl> carries none, so the most this element
        // can show is that the author's class arrives at all.
        expect(dl.classes()).toEqual(["authored-class"]);
        expect(dl.attributes("onclick")).toBe("doSomething()");
    });
});

describe("extraEntryWrapperAttributes on OrielRepeatableEntry (no frame, ADR-0036)", () => {
    installConsoleGuard();

    function repeatable(props: Record<string, unknown>): OrielNode {
        return {
            type: "repeatable-entry",
            props,
            children: [
                { type: "stack", children: [{ type: "text-entry", props: { label: "Name", value: "Ada" } }] },
            ],
        };
    }

    it("lands on its own root, since it draws no OrielEntryFrame", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: repeatable({ extraEntryWrapperAttributes: { "data-testid": "items-wrapper" } }) },
        });

        expect(wrapper.find('[data-slot="repeatable-entry"]').attributes("data-testid")).toBe("items-wrapper");
    });

    it("keeps the same data-slot precedence as the leaf frame", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: repeatable({ extraEntryWrapperAttributes: { "data-slot": "hijacked" } }) },
        });

        expect(wrapper.find('[data-slot="hijacked"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="repeatable-entry"]').exists()).toBe(false);
    });
});
