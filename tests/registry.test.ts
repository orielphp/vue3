import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import type { OrielEnvelope, OrielNode } from "../src";
import { createDefaultRegistry, createRegistry, OrielRenderer } from "../src";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const textNode = (content: string): OrielNode => ({
    type: "text",
    props: { content },
});

const envelope = (schema: OrielNode): OrielEnvelope => ({ protocol: 1, schema });

const LoudText = defineComponent({
    props: { content: { type: String, default: "" } },
    setup: (props) => () => h("strong", props.content.toUpperCase()),
});

describe("registry", () => {
    it("registers and resolves on the exact full type string only", () => {
        const registry = createRegistry();
        registry.register("vendor:thing", LoudText);

        expect(registry.resolve("vendor:thing")).toBe(LoudText);
        expect(registry.resolve("thing")).toBeUndefined();
        expect(registry.resolve("VENDOR:THING")).toBeUndefined();
        expect(registry.resolve("vendor:thing ")).toBeUndefined();
    });

    it("pre-registers the five core types in the default registry", () => {
        const registry = createDefaultRegistry();

        for (const type of ["stack", "card", "heading", "text", "badge"]) {
            expect(registry.resolve(type), type).toBeDefined();
        }
    });

    it("lets createDefaultRegistry overrides win over core components", () => {
        const registry = createDefaultRegistry({ text: LoudText });

        expect(registry.resolve("text")).toBe(LoudText);
    });

    it("resolves through the registry passed to OrielRenderer", () => {
        const wrapper = mount(OrielRenderer, {
            props: {
                envelope: envelope(textNode("hello")),
                registry: createDefaultRegistry({ text: LoudText }),
            },
        });

        expect(wrapper.find("strong").text()).toBe("HELLO");
    });

    it("re-resolves when the registry prop is swapped after mount", async () => {
        const wrapper = mount(OrielRenderer, {
            props: {
                envelope: envelope(textNode("hello")),
                registry: createDefaultRegistry(),
            },
        });

        expect(wrapper.find("strong").exists()).toBe(false);
        expect(wrapper.text()).toBe("hello");

        await wrapper.setProps({ registry: createDefaultRegistry({ text: LoudText }) });

        expect(wrapper.find("strong").text()).toBe("HELLO");
    });

    it("passes wire props through to components without a props declaration", () => {
        const registry = createDefaultRegistry({
            "my-widget": (props: Record<string, unknown>) => h("div", String(props.content)),
        });

        const wrapper = mount(OrielRenderer, {
            props: {
                envelope: envelope({ type: "my-widget", props: { content: "hi" } }),
                registry,
            },
        });

        expect(wrapper.text()).toBe("hi");
    });
});
