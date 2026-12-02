import { flushPromises, shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

// Stands in for Inertia's usePage(): one reactive object whose `url` is the page's url, as
// @inertiajs/vue3 exposes it. Inertia writes the response's url there on a visit, and keeps the
// current url on a preserveUrl visit (core `history.preserveUrl ? page.get().url : ...`).
const page = vi.hoisted(() => ({ value: undefined as unknown as { url: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => page.value,
    router: { reload: vi.fn() },
}));

import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { resetEffectBookkeeping } from "@/lib/effects";

const modals = useOrielModals();

function editNode(label = "Edit"): OrielNode {
    return { type: "action", props: { label, action: "/x" }, children: [{ type: "text-input", props: { name: "n" } }] };
}

beforeEach(() => {
    page.value = reactive({ url: "/projects/1/edit", props: { oriel: { effects: [] } } });
    resetEffectBookkeeping();
    modals.closeAll();
});

describe("an open modal and the page it was opened on", () => {
    it("closes when the reader goes to another page", async () => {
        shallowMount(OrielModalHost);
        modals.open(editNode());

        page.value.url = "/projects";
        await flushPromises();

        expect(modals.stack.value).toEqual([]);
    });

    it("stays open through a table query change, a partial reload and a preserveUrl round trip on the same page", async () => {
        shallowMount(OrielModalHost);
        modals.open(editNode());

        page.value.url = "/projects/1/edit?search=ada&page=2";
        await flushPromises();
        page.value.props = { oriel: { effects: [] }, regions: {} };
        await flushPromises();

        expect(modals.stack.value).toHaveLength(1);
    });

    it("keeps a modal the next page opens through its own effect", async () => {
        shallowMount(OrielModalHost);
        modals.open(editNode("Old"));

        page.value.url = "/orders";
        page.value.props = { oriel: { effects: [{ id: "e1", type: "open-modal", node: editNode("New") }] } };
        await flushPromises();

        expect(modals.stack.value.map((modal) => modal.node.props?.label)).toEqual(["New"]);
    });
});
