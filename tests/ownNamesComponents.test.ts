import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielContainerIcon from "@/components/layout/OrielContainerIcon.vue";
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
        ["a toggle buttons' size", (n: string) => mount(OrielToggleButtons, { props: { name: "s", label: "S", options: [{ value: "a", label: "A" }], size: n }, ...withForm(makeStubFormContext().context) }).html()],
    ])("%s draws what an unknown name draws", (_site, render) => {
        const drawn = render(name);

        expect(drawn).toBe(render("zzz-unknown"));
        expect(drawn).not.toContain("native code");
        spies.warn.mockClear();
    });
});
