import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";

const hoisted = vi.hoisted(() => ({ page: { props: {} } as { props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => hoisted.page,
}));

import OrielToaster from "@/components/OrielToaster.vue";
import { resetNotificationBookkeeping } from "@/lib/notifications";

// An explicit primary icon colour draws the primary token on a plain toast and inherits on a solid
// status toast, where text-primary fails contrast (ADR-0035, ADR-0010 amendment 2026-12-10).
async function iconClasses(notification: Record<string, unknown>): Promise<string> {
    hoisted.page.props = { oriel: { notifications: [{ id: "1", title: "Saved", icon: "info", iconColor: "primary", ...notification }] } };

    const wrapper = mount(OrielToaster, { attachTo: document.body });
    await nextTick();
    await flushPromises();
    await nextTick();
    await flushPromises();

    const classes = document.querySelector("[data-sonner-toast] svg")?.getAttribute("class") ?? "";
    wrapper.unmount();

    return classes;
}

beforeEach(() => {
    hoisted.page = reactive({ props: {} }) as typeof hoisted.page;
    resetNotificationBookkeeping();
});
afterEach(() => document.body.replaceChildren());

it("draws a primary icon in the primary token on a toast with no status", async () => {
    expect(await iconClasses({})).toContain("text-primary");
});

it("lets a primary icon inherit on a solid status toast", async () => {
    expect(await iconClasses({ status: "warning" })).not.toContain("text-primary");
});
