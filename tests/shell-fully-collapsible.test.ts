import { mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

// ADR-0181 slice 3, D9: v5's sidebarFullyCollapsibleOnDesktop(), the shell's `sidebarFullyCollapsibleOnDesktop` prop.
const hoisted = vi.hoisted(() => ({ page: null as unknown as { url: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: vi.fn(), visit: vi.fn(), post: vi.fn(), delete: vi.fn() },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        Link: define({
            props: { href: { type: String, required: true } },
            setup:
                (props, { slots }) =>
                () =>
                    render("a", { href: props.href }, slots.default?.()),
        }),
        Head: define({ setup: () => () => null }),
    };
});

import { OrielShell } from "@/index";

const mounted: VueWrapper[] = [];

function shell(props: Record<string, unknown>) {
    hoisted.page = reactive({ url: "/home", props: { orielNavigation: { groups: [{ items: [{ label: "Home", url: "/home" }] }] } } });
    mounted.push(mount(OrielShell, { props: { defaultOpen: false, ...props }, attachTo: document.body }));
}

const sidebar = () => document.querySelector<HTMLElement>('[data-slot="sidebar"][data-state]');

afterEach(() => {
    mounted.splice(0).forEach((view) => view.unmount());
});

describe("the fully collapsible desktop sidebar", () => {
    it("shrinks to an icon rail when closed, as before", () => {
        shell({});

        expect(sidebar()?.getAttribute("data-collapsible")).toBe("icon");
    });

    it("hides entirely when closed, and still draws the trigger that opens it again", () => {
        shell({ sidebarFullyCollapsibleOnDesktop: true });

        expect(sidebar()?.getAttribute("data-state")).toBe("collapsed");
        expect(sidebar()?.getAttribute("data-collapsible")).toBe("offcanvas");
        expect(document.querySelector('[data-slot="sidebar-trigger"]')).not.toBeNull();
    });
});
