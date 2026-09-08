import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import type { OrielEnvelope, OrielNode } from "@/index";
import { createDefaultRegistry, OrielNodeRenderer, OrielRenderer, SUPPORTED_PROTOCOL } from "@/index";
import { registryKey } from "@/registry";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

afterEach(() => {
    vi.unstubAllEnvs();
});

const textNode = (content: string): OrielNode => ({
    type: "text",
    props: { content },
});

describe("unknown type", () => {
    const unknownNode: OrielNode = {
        type: "mystery-widget",
        children: [textNode("should not render")],
    };

    it("renders a visible fallback and warns in development", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: unknownNode } });

        const fallback = wrapper.find('[data-oriel-unknown-type="mystery-widget"]');
        expect(fallback.exists()).toBe(true);
        expect(fallback.text()).toContain("mystery-widget");
        expect(wrapper.text()).not.toContain("should not render");

        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("mystery-widget");
        spies.warn.mockClear();
    });

    it("tells the reader something is missing in production, without naming the type", () => {
        // ADR-0077 D4. This test used to assert the OPPOSITE — "renders
        // nothing and warns in production" — and that was the hole rather
        // than the contract: a log is invisible to a reader, so a node whose
        // registration was missing or misspelled simply disappeared, which is
        // ADR-0074's own motivating shape reached by a different route.
        vi.stubEnv("NODE_ENV", "production");

        const wrapper = mount(OrielNodeRenderer, { props: { node: unknownNode } });
        const notice = wrapper.find('[data-slot="oriel-unrenderable-node"]');

        expect(notice.exists()).toBe(true);
        expect(notice.attributes("role")).toBe("alert");
        expect(notice.text()).toContain("could not be displayed");

        // The elected half of D4: the type is a developer's identifier and
        // does not go in a reader's page. Asserted three ways, because a
        // notice that leaked it through any of them would be the defect.
        expect(wrapper.text()).not.toContain("mystery-widget");
        expect(wrapper.html()).not.toContain("mystery-widget");
        expect(wrapper.find("[data-oriel-unknown-type]").exists()).toBe(false);

        // Children still do not render: they may be slot fragments that are
        // meaningless without the type's semantics.
        expect(wrapper.text()).not.toContain("should not render");

        // And the developer still gets the type, on the console, in BOTH
        // modes. This is the control that makes "production names nothing" a
        // deliberate scoping rather than a loss of information.
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("mystery-widget");
        spies.warn.mockClear();
    });

    it("does not fuzzy-resolve namespaced types onto core components", () => {
        const node: OrielNode = { type: "vendor:text", props: { content: "smuggled" } };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-oriel-unknown-type="vendor:text"]').exists()).toBe(true);
        expect(wrapper.text()).not.toContain("smuggled");

        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();
    });
});

describe("malformed nodes", () => {
    it("skips malformed entries in children without dropping the tree", () => {
        const node = {
            type: "stack",
            children: [null, textNode("ok"), 42],
        } as unknown as OrielNode;

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.text()).toBe("ok");
        expect(spies.warn).toHaveBeenCalledTimes(2);
        spies.warn.mockClear();
    });

    it("skips malformed entries in slot arrays", () => {
        // No core component renders a named slot since the card retired
        // (ADR-0028), so a local host component exercises the slot path.
        const SlotHost = defineComponent({
            name: "SlotHost",
            setup(_, { slots }) {
                return () => h("div", [slots.header?.(), slots.default?.()]);
            },
        });

        const registry = createDefaultRegistry({ "slot-host": SlotHost });

        const node = {
            type: "slot-host",
            slots: { header: [null] },
            children: [textNode("body")],
        } as unknown as OrielNode;

        const wrapper = mount(OrielNodeRenderer, {
            props: { node },
            global: { provide: { [registryKey as symbol]: ref(registry) } },
        });

        expect(wrapper.text()).toContain("body");
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();
    });

    it("renders nothing for a node without a string type", () => {
        const node = { props: { content: "x" } } as unknown as OrielNode;

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("*").exists()).toBe(false);
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();
    });
});

describe("unknown props and node keys", () => {
    it("ignores unknown props without leaking attributes", () => {
        const node: OrielNode = {
            type: "text",
            props: { content: "hello", mystery: "value" },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.text()).toBe("hello");
        expect(wrapper.attributes("mystery")).toBeUndefined();
    });

    it("ignores unknown node-level keys", () => {
        const node = {
            ...textNode("hello"),
            meta: { future: true },
        } as OrielNode;

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.text()).toBe("hello");
    });

    it("skips a hostile default entry in the slots map", () => {
        const node = {
            type: "stack",
            slots: { default: [textNode("smuggled")] },
            children: [textNode("legitimate")],
        } as OrielNode;

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.text()).toContain("legitimate");
        expect(wrapper.text()).not.toContain("smuggled");
    });
});

describe("protocol version mismatch", () => {
    const envelope = (protocol: number): OrielEnvelope => ({
        protocol,
        schema: textNode("hello"),
    });

    // The dev throw may make Vue log the unhandled render error; only that
    // noise is tolerated, anything else stays a test failure.
    const clearExpectedMismatchNoise = () => {
        const calls = [...spies.warn.mock.calls, ...spies.error.mock.calls];

        for (const call of calls) {
            expect(String(call[0])).toMatch(/unsupported protocol|unhandled error/i);
        }

        spies.warn.mockClear();
        spies.error.mockClear();
    };

    it("declares protocol 1 support", () => {
        expect(SUPPORTED_PROTOCOL).toBe(1);
    });

    it("fails hard in development on a higher version", () => {
        expect(() => mount(OrielRenderer, { props: { envelope: envelope(2) } }))
            .toThrowError(/protocol/i);

        clearExpectedMismatchNoise();
    });

    it("logs and renders nothing in production on a higher version", () => {
        vi.stubEnv("NODE_ENV", "production");

        const wrapper = mount(OrielRenderer, { props: { envelope: envelope(2) } });

        expect(wrapper.find("*").exists()).toBe(false);
        expect(spies.error).toHaveBeenCalledOnce();
        expect(String(spies.error.mock.calls[0]?.[0])).toContain("2");
        spies.error.mockClear();
    });

    it("treats any other version the same as a higher one", () => {
        expect(() => mount(OrielRenderer, { props: { envelope: envelope(0) } }))
            .toThrowError(/protocol/i);

        clearExpectedMismatchNoise();
    });

    it("renders the supported version without noise", () => {
        const wrapper = mount(OrielRenderer, {
            props: { envelope: envelope(SUPPORTED_PROTOCOL) },
        });

        expect(wrapper.text()).toBe("hello");
    });

    it("ignores unknown envelope keys added additively within a version", () => {
        const additive = {
            protocol: SUPPORTED_PROTOCOL,
            schema: textNode("hello"),
            meta: { trace: "abc" },
        } as OrielEnvelope;

        const wrapper = mount(OrielRenderer, { props: { envelope: additive } });

        expect(wrapper.text()).toBe("hello");
    });
});
