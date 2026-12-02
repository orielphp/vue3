import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const visit = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    router: { visit: (...args: unknown[]) => visit(...args) },
}));

import OrielItemActions from "@/components/items/OrielItemActions.vue";
import type { OrielNode } from "@/index";

beforeEach(() => {
    visit.mockReset();
});

// An item's answer can move the url of one of its actions; the drawn button keeps its instance and
// must open the url the item now answers.
describe("an item action whose answered url moves", () => {
    it("opens the url the item answers now, on the same button", async () => {
        const actions: OrielNode[] = [{ type: "action", key: "open", props: { label: "Open", url: "/tasks/1" } }];
        const wrapper = mount(OrielItemActions, { props: { actions, position: 0, overrides: { open: { url: "/tasks/1" } }, onFire: vi.fn() } });
        const before = wrapper.findComponent({ name: "OrielAction" }).vm.$.uid;

        await wrapper.setProps({ overrides: { open: { url: "/tasks/2" } } });
        await wrapper.get("button").trigger("click");

        expect(wrapper.findComponent({ name: "OrielAction" }).vm.$.uid).toBe(before);
        expect(visit.mock.calls[0]?.[0]).toBe("/tasks/2");
    });
});
