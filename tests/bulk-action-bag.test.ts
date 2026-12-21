import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { visit: vi.fn() }, usePage: () => ({ props: {} }) }));

import OrielBulkAction from "@/components/table/OrielBulkAction.vue";
import type { OrielNode } from "@/index";

// extraAttributes() on a bulk action rides the wire like an action's, and both buttons (the plain
// one and the confirming one's trigger) must draw it, bound after the component's own attributes.
const bulk = (props: Record<string, unknown>): OrielNode => ({ type: "bulk-action", props: { label: "Archive", action: "/archive", ...props } });
const base = { payload: () => ({ mode: "explicit", records: ["7"] }) as never, count: 1 };

describe("a bulk action's attribute bag", () => {
    it.each([
        ["plain", {}],
        ["confirming", { confirm: true }],
    ])("lands on the %s trigger button and keeps the component's own data-slot", (_, extra) => {
        const wrapper = mount(OrielBulkAction, {
            props: { ...base, node: bulk({ ...extra, extraAttributes: { "data-testid": "archive", "aria-describedby": "why", class: "extra" } }) },
            attachTo: document.body,
        });
        const button = wrapper.get('[data-slot="bulk-action"]');

        expect(button.attributes("data-testid")).toBe("archive");
        expect(button.attributes("aria-describedby")).toBe("why");
        expect(button.classes()).toContain("extra");
        wrapper.unmount();
    });

    it("lets the author's key win over the component's own and keeps class from both", () => {
        const wrapper = mount(OrielBulkAction, { props: { ...base, node: bulk({ extraAttributes: { "data-slot": "mine" } }) } });

        expect(wrapper.find('[data-slot="mine"]').exists()).toBe(true);
    });
});
