import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
    // Any property or construction answers itself, and it is not a thenable,
    // so an adapter can drive a stand-in instance as far as it likes. A call
    // answers itself too, or `false` for a stand-in whose calls the adapter
    // reads as state (Tiptap's `isActive()` reaches `aria-pressed`).
    function anything(calls: "self" | "false" = "self"): unknown {
        const target = function () {};
        const proxy: unknown = new Proxy(target, {
            get: (_target, key) => (key === "then" ? undefined : proxy),
            apply: () => (calls === "false" ? false : proxy),
            construct: () => proxy as object,
        });

        return proxy;
    }

    const created = { chart: 0, easymde: 0, tiptap: 0, slider: 0 };

    return {
        anything,
        created,
        Instance: (kind: keyof typeof created, calls: "self" | "false" = "self") =>
            class {
                constructor() {
                    created[kind] += 1;

                    return anything(calls) as object;
                }
            },
    };
});

vi.mock("@/lib/chart", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/chart")>()),
    loadChart: () => Promise.resolve(hoisted.Instance("chart")),
}));
vi.mock("easymde", () => ({ default: hoisted.Instance("easymde") }));
vi.mock("nouislider", () => ({
    default: {
        create: (target: HTMLElement) => {
            hoisted.created.slider += 1;

            // The instance the control drives, down to what it reads back.
            return { target, on: () => {}, get: () => [200, 700], set: () => {}, disable: () => {}, enable: () => {}, destroy: () => {} };
        },
    },
}));
vi.mock("@tiptap/core", () => ({ Editor: hoisted.Instance("tiptap", "false"), Node: hoisted.anything(), Mark: hoisted.anything(), mergeAttributes: hoisted.anything() }));
vi.mock("@tiptap/starter-kit", () => ({ StarterKit: hoisted.anything() }));
vi.mock("@tiptap/extension-subscript", () => ({ Subscript: hoisted.anything() }));
vi.mock("@tiptap/extension-superscript", () => ({ Superscript: hoisted.anything() }));
vi.mock("@tiptap/extension-text-align", () => ({ TextAlign: hoisted.anything() }));
vi.mock("@tiptap/extension-image", () => ({ Image: hoisted.anything() }));
vi.mock("@tiptap/extension-table", () => ({ TableKit: hoisted.anything() }));
vi.mock("@tiptap/extension-highlight", () => ({ Highlight: hoisted.anything() }));
vi.mock("@tiptap/extension-details", () => ({ Details: hoisted.anything(), DetailsSummary: hoisted.anything(), DetailsContent: hoisted.anything() }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { describeWithFixtures, loadFixture } from "./fixtures";

afterEach(() => {
    hoisted.created.chart = 0;
    hoisted.created.easymde = 0;
    hoisted.created.tiptap = 0;
    hoisted.created.slider = 0;
});

/**
 * The adapters that load their library lazily build it after an await. Unmounted while the chunk
 * loads (a page left mid-load, a modal closed, a reactive answer that dropped the field), an
 * adapter must not build an instance on a detached element that its already-run unmount hook will
 * never destroy.
 */
describeWithFixtures.each([
    ["a chart", "nodes/chart.json", "chart"],
    ["a markdown editor", "nodes/markdown-editor.json", "easymde"],
    ["a rich editor", "nodes/rich-editor.json", "tiptap"],
    ["a slider", "nodes/slider-range.json", "slider"],
] as const)("%s loaded lazily", (_label, fixture, kind) => {
    // Nor throws: a continuation that ran on and failed on a detached element
    // builds nothing too, and Vue only warns about the error.
    it("builds nothing, and throws nothing, when it unmounts before its library has loaded", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>(fixture) }, attachTo: document.body });

        wrapper.unmount();
        await flushPromises();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(hoisted.created[kind]).toBe(0);
        expect(warn.mock.calls.flat().map(String).join(" ")).not.toContain("Unhandled error");

        warn.mockRestore();
    });

    it("builds its instance once the library has loaded, while mounted", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>(fixture) }, attachTo: document.body });

        await vi.waitFor(() => expect(hoisted.created[kind]).toBe(1));

        wrapper.unmount();
    });
});
