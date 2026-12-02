import { flushPromises, mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";

// noUiSlider is an optional peer dependency. A host that renders a slider without installing it
// gets the failure caught and named, not an unhandled rejection and a field with no handle.
vi.mock("nouislider", () => {
    throw new Error("Cannot find module 'nouislider'");
});

vi.mock("@inertiajs/vue3", async (importOriginal) => ({ ...(await importOriginal<typeof import("@inertiajs/vue3")>()), usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { consoleSpies } from "./console-guard";

it("says what is missing, and throws nothing, when noUiSlider is not installed", async () => {
    const node: OrielNode = { type: "slider", props: { name: "price", label: "Price" } };
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(consoleSpies.error.mock.calls.flat().map(String).join(" ")).toContain("npm install nouislider@^15.8");
    consoleSpies.error.mockClear();
    expect(wrapper.find('[role="slider"]').exists()).toBe(false);

    wrapper.unmount();
});
