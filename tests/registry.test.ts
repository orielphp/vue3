import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import type { OrielEnvelope, OrielNode } from "@/index";
import { createDefaultRegistry, createRegistry, OrielRenderer } from "@/index";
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

    it("pre-registers the core layout and leaf types in the default registry", () => {
        const registry = createDefaultRegistry();

        for (const type of ["stack", "section", "grid", "fieldset", "heading", "text", "badge"]) {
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

    it("registers a field default with the bundled register signature (ADR-0011 D6)", () => {
        const registry = createRegistry();
        const resolver = (node: OrielNode) => (node.props?.default as number | undefined) ?? 0;
        registry.register("acme:rating", LoudText, resolver);

        expect(registry.resolve("acme:rating")).toBe(LoudText);
        expect(registry.fieldDefault("acme:rating")).toBe(resolver);
        expect(registry.fieldDefault("acme:unknown")).toBeUndefined();
    });

    it("accepts a bundled component-and-default entry in the constructor", () => {
        const resolver = () => 7;
        const registry = createDefaultRegistry({ "acme:rating": { component: LoudText, fieldDefault: resolver } });

        expect(registry.resolve("acme:rating")).toBe(LoudText);
        expect(registry.fieldDefault("acme:rating")).toBe(resolver);
    });

    it("carries default resolvers for the core field types and none for display types", () => {
        const registry = createDefaultRegistry();

        expect(registry.fieldDefault("text-input")?.({ type: "text-input", props: { name: "x", default: "seed" } }, registry)).toBe("seed");
        expect(registry.fieldDefault("checkbox")?.({ type: "checkbox", props: { name: "x" } }, registry)).toBe(false);
        expect(registry.fieldDefault("text")).toBeUndefined();
    });
});
