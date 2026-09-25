import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";

// noUiSlider is an OPTIONAL peer dependency (ADR-0105 D1). A host that renders a
// slider without installing it met an unhandled rejection and a field with no
// handle (the review's F10); the failure is now caught and named.
vi.mock("nouislider", () => {
    throw new Error("Cannot find module 'nouislider'");
});

vi.mock("@inertiajs/vue3", async (importOriginal) => ({ ...(await importOriginal<typeof import("@inertiajs/vue3")>()), usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

afterEach(() => vi.restoreAllMocks());

it("says what is missing, and throws nothing, when noUiSlider is not installed", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const node: OrielNode = { type: "slider", props: { name: "price", label: "Price" } };
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(error.mock.calls.flat().map(String).join(" ")).toContain("npm install nouislider@15.8.1");
    expect(wrapper.find('[role="slider"]').exists()).toBe(false);

    wrapper.unmount();
});
