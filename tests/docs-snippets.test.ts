// Verifies the Vue/TS examples in ../oriel/docs (09-extending.md, 03-rendering-schemas.md).
// Every runnable snippet in those pages is reproduced here so a docs change that
// breaks against the renderer fails the green bar.
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { computed, defineComponent, h, inject, provide } from "vue";
import type { OrielEnvelope, OrielFormContext, OrielNode } from "@/index";
import { createDefaultRegistry, OrielRenderer, orielFormKey, useOrielField } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const envelope = (schema: OrielNode): OrielEnvelope => ({ protocol: 1, schema });

// docs/09-extending.md, "Registering a custom component": StatCard declares the props it expects,
// so the renderer passes through only those.
const StatCard = defineComponent({
    props: {
        label: { type: String, default: "" },
        value: { type: String, default: "" },
    },
    setup: (props) => () =>
        h("div", { class: "stat-card" }, [
            h("p", { class: "label" }, props.label),
            h("p", { class: "value" }, props.value),
        ]),
});

// docs/09-extending.md, "Registering a custom field" (primary path): binds one value through
// useOrielField, as the page shows.
const UseOrielFieldTextField = defineComponent({
    props: {
        name: { type: String, default: undefined },
        label: { type: String, default: undefined },
        default: { type: String, default: undefined },
    },
    setup(props) {
        const { model, error, validate } = useOrielField<string>(() => props.name, props.default ?? "");

        return () =>
            h("div", [
                h("label", props.label),
                h("input", {
                    value: model.value,
                    onInput: (event: Event) => {
                        model.value = (event.target as HTMLInputElement).value;
                    },
                    onBlur: validate,
                }),
                error.value ? h("p", { class: "error" }, error.value) : null,
            ]);
    },
});

// docs/09-extending.md, "Reaching for the form context directly" (escape hatch): injects
// OrielFormContext through orielFormKey, as the page shows.
const CustomTextField = defineComponent({
    props: {
        name: { type: String, default: undefined },
        label: { type: String, default: undefined },
        default: { type: String, default: undefined },
    },
    setup(props) {
        const form = inject<OrielFormContext>(orielFormKey);

        const model = computed<string>({
            get: () => (form && props.name ? (form.value(props.name) as string) : props.default ?? ""),
            set: (value) => {
                if (form && props.name) {
                    form.setValue(props.name, value);
                }
            },
        });

        const error = computed(() => (form && props.name ? form.errorFor(props.name) : undefined));

        function validate(): void {
            if (form && props.name) {
                form.validate(props.name);
            }
        }

        return () =>
            h("div", [
                h("label", props.label),
                h("input", {
                    value: model.value,
                    onInput: (event: Event) => {
                        model.value = (event.target as HTMLInputElement).value;
                    },
                    onBlur: validate,
                }),
                error.value ? h("p", { class: "error" }, error.value) : null,
            ]);
    },
});

describe("docs/09-extending: custom display component", () => {
    it("resolves a namespaced custom type through createDefaultRegistry and renders its props", () => {
        const registry = createDefaultRegistry({ "acme:stat-card": StatCard });

        const wrapper = mount(OrielRenderer, {
            props: {
                envelope: envelope({
                    type: "acme:stat-card",
                    props: { label: "Revenue", value: "$1,240", extra: "not declared" },
                }),
                registry,
            },
        });

        expect(wrapper.find(".label").text()).toBe("Revenue");
        expect(wrapper.find(".value").text()).toBe("$1,240");
        // The core types still resolve alongside the custom one.
        expect(registry.resolve("text")).toBeDefined();
    });
});

describe("docs/09-extending: custom field via useOrielField", () => {
    function harness(context: OrielFormContext, node: OrielNode) {
        return defineComponent({
            setup() {
                provide(orielFormKey, context);
                return () => h(UseOrielFieldTextField, node.props as Record<string, unknown>);
            },
        });
    }

    it("reads, writes, validates, and surfaces errors through the form", async () => {
        const state: Record<string, unknown> = { nickname: "Ada" };
        const validated: string[] = [];
        const context: OrielFormContext = {
            value: (name) => state[name],
            setValue: (name, value) => {
                state[name] = value;
            },
            errorFor: (name) => (name === "nickname" ? "Too short." : undefined),
            errorsFor: (name) => (name === "nickname" ? ["Too short."] : []),
            setErrors: () => {},
            errorKeysFor: (name) => (name === "nickname" ? ["nickname"] : []),
            validate: (name) => {
                validated.push(name);
            },
            clearErrors: () => {},
            validateOnly: () => {},
        };

        const wrapper = mount(
            harness(context, { type: "acme:custom-input", props: { name: "nickname", label: "Nickname" } }),
        );

        const input = wrapper.find("input");
        expect((input.element as HTMLInputElement).value).toBe("Ada"); // reads the bound value

        await input.setValue("Grace");
        expect(state.nickname).toBe("Grace"); // writes back through the form

        await input.trigger("blur");
        expect(validated).toEqual(["nickname"]); // triggers live validation

        expect(wrapper.find(".error").text()).toBe("Too short."); // surfaces the error
    });

    it("falls back to the provided default when rendered outside a form", async () => {
        const wrapper = mount(UseOrielFieldTextField, {
            props: { name: "nickname", label: "Nickname", default: "Ada" },
        });

        const input = wrapper.find("input");
        expect((input.element as HTMLInputElement).value).toBe("Ada"); // uses the fallback

        await input.setValue("Grace");
        expect((input.element as HTMLInputElement).value).toBe("Grace"); // holds local state standalone
    });
});

describe("docs/09-extending: custom field via the form context (escape hatch)", () => {
    function harness(context: OrielFormContext, node: OrielNode) {
        return defineComponent({
            setup() {
                provide(orielFormKey, context);
                return () => h(CustomTextField, node.props as Record<string, unknown>);
            },
        });
    }

    it("reads, writes, validates, and surfaces errors through OrielFormContext", async () => {
        const state: Record<string, unknown> = { nickname: "Ada" };
        const validated: string[] = [];
        const context: OrielFormContext = {
            value: (name) => state[name],
            setValue: (name, value) => {
                state[name] = value;
            },
            errorFor: (name) => (name === "nickname" ? "Too short." : undefined),
            errorsFor: (name) => (name === "nickname" ? ["Too short."] : []),
            setErrors: () => {},
            errorKeysFor: (name) => (name === "nickname" ? ["nickname"] : []),
            validate: (name) => {
                validated.push(name);
            },
            clearErrors: () => {},
            validateOnly: () => {},
        };

        const wrapper = mount(
            harness(context, { type: "acme:custom-input", props: { name: "nickname", label: "Nickname" } }),
        );

        const input = wrapper.find("input");
        expect((input.element as HTMLInputElement).value).toBe("Ada"); // reads the injected value

        await input.setValue("Grace");
        expect(state.nickname).toBe("Grace"); // writes back through setValue

        await input.trigger("blur");
        expect(validated).toEqual(["nickname"]); // triggers live validation

        expect(wrapper.find(".error").text()).toBe("Too short."); // surfaces the error
    });
});
