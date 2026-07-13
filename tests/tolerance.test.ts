import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrielEnvelope, OrielNode } from "../src";
import { OrielNodeRenderer, OrielRenderer, SUPPORTED_PROTOCOL } from "../src";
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

    it("renders nothing and warns in production", () => {
        vi.stubEnv("NODE_ENV", "production");

        const wrapper = mount(OrielNodeRenderer, { props: { node: unknownNode } });

        expect(wrapper.find("*").exists()).toBe(false);
        expect(wrapper.text()).toBe("");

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
            type: "card",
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

    it("declares protocol 1 support", () => {
        expect(SUPPORTED_PROTOCOL).toBe(1);
    });

    it("fails hard in development on a higher version", () => {
        expect(() => mount(OrielRenderer, { props: { envelope: envelope(2) } }))
            .toThrowError(/protocol/i);

        spies.warn.mockClear();
        spies.error.mockClear();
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

        spies.warn.mockClear();
        spies.error.mockClear();
    });

    it("renders the supported version without noise", () => {
        const wrapper = mount(OrielRenderer, {
            props: { envelope: envelope(SUPPORTED_PROTOCOL) },
        });

        expect(wrapper.text()).toBe("hello");
    });
});
