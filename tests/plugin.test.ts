import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[], page: { props: {} as Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => hoisted.page,
    };
});

import type { OrielEnvelope, OrielNode, OrielPlugin } from "@/index";
import { createDefaultRegistry, createOriel, OrielNodeRenderer, OrielRenderer, resolveIcon } from "@/index";
import { consoleSpies } from "./console-guard";
import { acme, AcmeLogo } from "./acme-plugin";

const envelope = (schema: OrielNode): OrielEnvelope => ({ protocol: 1, schema });

const Marker = (label: string) => defineComponent({ render: () => h("i", { "data-slot": "marker" }, label) });

const plugin = (name: string, components: OrielPlugin["components"] = {}, icons: OrielPlugin["icons"] = {}): OrielPlugin => ({ name, components, icons });

describe("an installed plugin", () => {
    beforeEach(() => {
        hoisted.forms.length = 0;
    });

    it("draws its component, resolves its icon and seeds its custom field from a wire tree", () => {
        const wrapper = mount(OrielRenderer, {
            props: {
                envelope: envelope({
                    type: "stack",
                    children: [
                        { type: "acme:stat-card", props: { label: "Revenue", value: "$1,240" } },
                        {
                            type: "form",
                            props: { action: "/reviews" },
                            children: [
                                { type: "acme:rating", props: { name: "score", default: 4 } },
                                { type: "acme:rating", props: { name: "other" } },
                            ],
                        },
                    ],
                }),
            },
            global: { plugins: [createOriel({ plugins: [acme] })] },
        });

        expect(wrapper.get('[data-slot="acme-stat-card"]').text()).toContain("$1,240");
        expect(resolveIcon("acme-logo")).toBe(AcmeLogo);

        const form = hoisted.forms[hoisted.forms.length - 1] as Record<string, unknown>;

        expect(form.score).toBe(4);
        expect(form.other).toBe(0);
        expect(wrapper.findAll('[data-slot="acme-rating"]')).toHaveLength(2);
    });

    it("reaches a node drawn outside any OrielRenderer, as the modal host draws one", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "acme:stat-card", props: { label: "Revenue", value: "$1" } } },
            global: { plugins: [createOriel({ plugins: [acme] })] },
        });

        expect(wrapper.find('[data-slot="acme-stat-card"]').exists()).toBe(true);
    });

    it("lets an explicit registry prop win over the installed one", () => {
        const wrapper = mount(OrielRenderer, {
            props: {
                envelope: envelope({ type: "acme:stat-card" }),
                registry: createDefaultRegistry({ "acme:stat-card": Marker("prop") }),
            },
            global: { plugins: [createOriel({ plugins: [acme] })] },
        });

        expect(wrapper.get('[data-slot="marker"]').text()).toBe("prop");
    });

    it("exposes the registry it built, with the core types in it", () => {
        const oriel = createOriel({ plugins: [acme] });

        expect(oriel.registry.resolve("acme:stat-card")).toBeDefined();
        expect(oriel.registry.resolve("section")).toBeDefined();
        expect(oriel.registry.fieldDefault("acme:rating")).toBeTypeOf("function");
    });

    it("registers its chart plugins", async () => {
        const chart = await import("@/lib/chart");
        const spy = vi.spyOn(chart, "registerChartPlugins");
        const extension = { id: "acme-chart" };

        mount(OrielRenderer, {
            props: { envelope: envelope({ type: "text", props: { content: "x" } }) },
            global: { plugins: [createOriel({ plugins: [{ name: "acme-charts", chartPlugins: [extension] }] })] },
        });

        expect(spy).toHaveBeenCalledWith(extension);
    });
});

describe("a duplicate type key", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("goes to the plugin installed later, and development warns naming both plugins", () => {
        const first = Marker("first");
        const second = Marker("second");
        const { registry } = createOriel({
            plugins: [plugin("one", { "acme:card": first }), plugin("two", { "acme:card": second })],
        });

        expect(registry.resolve("acme:card")).toBe(second);
        expect(consoleSpies.warn).toHaveBeenCalledTimes(1);
        expect(consoleSpies.warn.mock.calls[0]![0]).toContain('Plugin "two" registers "acme:card", which replaces the one from plugin "one"');
        consoleSpies.warn.mockClear();
    });

    it("is not a duplicate when the same plugin object is listed twice", () => {
        const { registry } = createOriel({ plugins: [acme, acme] });

        expect(registry.resolve("acme:stat-card")).toBeDefined();
    });

    it("stays silent in production", () => {
        vi.stubEnv("NODE_ENV", "production");
        const second = Marker("second");
        const { registry } = createOriel({
            plugins: [plugin("one", { "acme:card": Marker("first"), text: Marker("core") }), plugin("two", { "acme:card": second })],
        });

        expect(registry.resolve("acme:card")).toBe(second);
        expect(consoleSpies.warn).not.toHaveBeenCalled();
    });
});

describe("a plugin overriding a core key", () => {
    it("replaces the core component, and development warns", () => {
        const loud = Marker("loud");
        const { registry } = createOriel({ plugins: [plugin("acme", { text: loud })] });

        expect(registry.resolve("text")).toBe(loud);
        expect(consoleSpies.warn).toHaveBeenCalledTimes(1);
        expect(consoleSpies.warn.mock.calls[0]![0]).toContain('Plugin "acme" registers "text", which replaces the core component');
        consoleSpies.warn.mockClear();
    });
});

describe("a plugin key that is not vendor:name", () => {
    it("is registered, and development warns that it should be namespaced", () => {
        const { registry } = createOriel({ plugins: [plugin("acme", { "stat-card": Marker("x") })] });

        expect(registry.resolve("stat-card")).toBeDefined();
        expect(consoleSpies.warn.mock.calls[0]![0]).toContain('Plugin "acme" registers "stat-card", which is not a vendor:name type');
        consoleSpies.warn.mockClear();
    });
});

describe("the application's own components", () => {
    it("replace a plugin key and a core key silently", () => {
        const mine = Marker("mine");
        const { registry } = createOriel({
            plugins: [acme],
            components: { "acme:stat-card": mine, text: mine },
        });

        expect(registry.resolve("acme:stat-card")).toBe(mine);
        expect(registry.resolve("text")).toBe(mine);
        expect(consoleSpies.warn).not.toHaveBeenCalled();
    });
});

describe("a duplicate icon", () => {
    it("goes to the later registration, and development warns naming the plugin", () => {
        const earlier = Marker("a");
        const later = Marker("b");

        mount(OrielRenderer, {
            props: { envelope: envelope({ type: "text", props: { content: "x" } }) },
            global: {
                plugins: [createOriel({ plugins: [plugin("one", {}, { "dup-icon": earlier }), plugin("two", {}, { "dup-icon": later })] })],
            },
        });

        expect(resolveIcon("dup-icon")).toBe(later);
        expect(consoleSpies.warn.mock.calls[0]![0]).toContain('Plugin "two" registers icon "dup-icon", which replaces one already registered');
        consoleSpies.warn.mockClear();
    });
});
