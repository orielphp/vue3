import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        router: { post: vi.fn(), reload: vi.fn(), visit: vi.fn() },
        useForm: (method: string, url: string, data: Record<string, unknown>) => makeStubForm(method, url, data),
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "{}", headers: {} }) }) },
    };
});

import type { OrielNode } from "@/index";
import OrielForm from "@/components/OrielForm.vue";
import OrielModal from "@/components/OrielModal.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

function exportNode(extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "action",
        key: "export",
        props: { label: "Export members", action: "/members/export/export", ...extra },
        children: [{ type: "checkbox", props: { name: "columnMap.name.isEnabled", label: "Name enabled", default: true } }],
    };
}

afterEach(() => {
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
});

it("submits an export with the page's query string, so the rows are the ones the reader sees", async () => {
    window.history.replaceState(null, "", "/members?search=gr&sort=-name");

    const wrapper = mount(OrielModal, { props: { node: exportNode({ carriesTableState: true }), chrome }, attachTo: document.body });
    await flushPromises();

    expect(wrapper.findComponent(OrielForm).props("action")).toBe("/members/export/export?search=gr&sort=-name");

    wrapper.unmount();
});

it("leaves an ordinary modal's submit url alone", async () => {
    window.history.replaceState(null, "", "/members?search=gr");

    const wrapper = mount(OrielModal, { props: { node: exportNode(), chrome }, attachTo: document.body });
    await flushPromises();

    expect(wrapper.findComponent(OrielForm).props("action")).toBe("/members/export/export");

    wrapper.unmount();
});
