import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return {
        ...actual,
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
    };
});

vi.mock("vue-sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

afterEach(() => {
    vi.restoreAllMocks();
});

function numberForm(): OrielNode {
    return {
        type: "form",
        props: { action: "/orders", submitLabel: "Save" },
        children: [
            { type: "text-input", props: { name: "count", label: "Count", inputType: "number" } },
            { type: "text-input", props: { name: "code", label: "Code" } },
        ],
    };
}

// The server casts a number input's posted string (Form::castNumericState()) on the premise that
// the renderer itself posts a number; this pins the premise at the request.
describe("a number input", () => {
    it("posts what the reader typed as a number, and a text input posts a string", async () => {
        const bodies: unknown[] = [];

        vi.spyOn(router, "post").mockImplementation((_url, data) => {
            bodies.push(structuredClone(data));
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node: numberForm() }, attachTo: document.body });
        const [count, code] = wrapper.findAll("input");

        await count!.setValue("1e2");
        await code!.setValue("7");
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(bodies).toEqual([{ count: 100, code: "7" }]);

        wrapper.unmount();
    });
});
