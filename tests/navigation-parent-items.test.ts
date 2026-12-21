import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, reactive } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ADR-0181 slice 3: parent items. happy-dom has no layout, so the indent on the logical start side
// and the rail are proven in the playground browser test.
const hoisted = vi.hoisted(() => ({ page: null as unknown as { url: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: vi.fn(), visit: vi.fn(), post: vi.fn(), delete: vi.fn() },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        Link: define({ props: { href: { type: String, required: true } }, setup: (props, { slots }) => () => render("a", { href: props.href }, slots.default?.()) }),
        Head: define({ setup: () => () => null }),
    };
});

import { OrielShell, registerIcons } from "@/index";
import { activeNavigationUrl } from "@/composables/orielNavigation";
import type { OrielNavigationGroup } from "@/index";

const groups: OrielNavigationGroup[] = [
    { items: [{ label: "Home", url: "/home" }] },
    {
        label: "Admin",
        collapsible: false,
        items: [
            { label: "Settings", url: "/settings", icon: "cog", children: [{ label: "Security", url: "/settings/security", icon: "lock" }, { label: "Billing", url: "/settings/billing", badge: { value: "2" } }] },
            { label: "Users", url: "/users" },
        ],
    },
];

const mounted: VueWrapper[] = [];

function shell(url: string, props: Record<string, unknown> = {}, nav: OrielNavigationGroup[] = groups) {
    hoisted.page = reactive({ url, props: { orielNavigation: { groups: nav } } });
    mounted.push(mount(OrielShell, { props, attachTo: document.body }));
}

const sub = () => [...document.querySelectorAll<HTMLElement>('[data-slot="sidebar-menu-sub"] a[data-slot="shell-item"]')];
const link = (href: string) => document.querySelector<HTMLElement>(`a[data-slot="shell-item"][href="${href}"]`);

beforeEach(() => {
    localStorage.clear();
    document.cookie = "sidebar_state=; max-age=0; path=/";
    registerIcons({ cog: defineComponent({ render: () => h("svg") }), lock: defineComponent({ render: () => h("svg") }) });
});

afterEach(() => {
    mounted.splice(0).forEach((view) => view.unmount());
});

describe("activeNavigationUrl with children", () => {
    it("matches a child url by the longest prefix, so the parent is not the active one on a child page", () => {
        expect(activeNavigationUrl(groups, "/settings/security/keys")).toBe("/settings/security");
        expect(activeNavigationUrl(groups, "/settings/profile")).toBe("/settings");
        expect(activeNavigationUrl(groups, "/settings-archive")).toBeNull();
    });
});

describe("the sidebar", () => {
    it("draws the children under their parent, in a sub menu, while the parent is the current page", () => {
        shell("/settings");

        expect(sub().map((node) => node.textContent?.trim())).toEqual(["Security", "Billing2"]);
        expect(link("/settings")?.getAttribute("aria-current")).toBe("page");
        expect(link("/settings")?.closest("li")?.querySelector(':scope > [data-slot="sidebar-menu-sub"]')).not.toBeNull();
    });

    it("keeps the children drawn on a child page, marks that child current and the parent as holding it", () => {
        shell("/settings/billing");

        expect(sub()).toHaveLength(2);
        expect(link("/settings/billing")?.getAttribute("aria-current")).toBe("page");
        expect(link("/settings")?.getAttribute("aria-current")).toBeNull();
        expect(link("/settings")?.getAttribute("data-has-active-child")).toBe("true");
    });

    it("does not mark a parent current when its own isActiveWhen and its child's both answer true", () => {
        shell("/anywhere", {}, [{ items: [{ label: "Settings", url: "/settings", icon: "cog", active: true, children: [{ label: "Security", url: "/settings/security", active: true }] }] }]);

        expect(link("/settings")?.getAttribute("aria-current")).toBeNull();
        expect(link("/settings/security")?.getAttribute("aria-current")).toBe("page");
    });

    it("draws no children on another page, as v5 does, and marks nothing as holding one", () => {
        shell("/users");

        expect(sub()).toHaveLength(0);
        expect(link("/settings")?.hasAttribute("data-has-active-child")).toBe(false);
        expect(link("/settings/security")).toBeNull();
    });

    it("draws a child's icon, badge and an item with no children as before", () => {
        shell("/settings");

        expect(link("/settings/security")?.querySelector("svg")).not.toBeNull();
        expect(document.querySelector('[data-slot="sidebar-menu-sub"] [data-slot="shell-item-badge"]')?.textContent).toBe("2");
        expect(link("/users")?.closest("li")?.querySelector('[data-slot="sidebar-menu-sub"]')).toBeNull();
    });
});

describe("the top bar", () => {
    async function open(): Promise<void> {
        document.querySelector('[data-slot="shell-topbar-group"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
        await flushPromises();
    }

    it("lists a parent and its children in one block of the group's menu, set off from the next, and marks the group", async () => {
        shell("/settings/security", { topNavigation: true });
        await open();
        const menu = document.querySelector('[data-slot="shell-topbar-menu"]')!;

        expect([...menu.querySelectorAll('a[data-slot="shell-item"]')].map((node) => node.getAttribute("href"))).toEqual(["/settings", "/settings/security", "/settings/billing", "/users"]);
        expect(menu.querySelectorAll('[data-slot="dropdown-menu-separator"]')).toHaveLength(1);
        expect(menu.querySelector('a[href="/settings/security"]')?.getAttribute("aria-current")).toBe("page");
        expect(document.querySelector('[data-slot="shell-topbar-group"]')?.getAttribute("data-active")).toBe("true");
    });

    it("turns an ungrouped parent into a menu whose first entry is the parent itself", async () => {
        shell("/elsewhere", { topNavigation: true }, [{ items: [{ label: "Settings", url: "/settings", icon: "cog", children: [{ label: "Security", url: "/settings/security" }] }] }]);
        const trigger = document.querySelector<HTMLElement>('[data-slot="shell-topbar-parent"]')!;

        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
        await flushPromises();

        expect([...document.querySelectorAll('[data-slot="shell-topbar-menu"] a[data-slot="shell-item"]')].map((node) => node.getAttribute("href"))).toEqual(["/settings", "/settings/security"]);
    });
});
