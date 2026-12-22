import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, reactive } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ADR-0181 slice 2: collapsible sidebar groups. happy-dom has no layout, so the zero height and the
// focus order of a closed group are proven in the playground browser test.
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
import type { OrielNavigationGroup } from "@/index";

const STORAGE = "oriel.shell.collapsedGroups";

const groups: OrielNavigationGroup[] = [
    { items: [{ label: "Home", url: "/home" }] },
    { label: "Work", icon: "briefcase", items: [{ label: "Projects", url: "/projects" }, { label: "Tasks", url: "/tasks" }] },
    { label: "Admin", collapsed: true, items: [{ label: "Users", url: "/users" }] },
    { label: "Fixed", collapsible: false, items: [{ label: "Billing", url: "/billing" }] },
];

const mounted: VueWrapper[] = [];

function shell(url = "/home", props: Record<string, unknown> = {}, nav: OrielNavigationGroup[] = groups) {
    hoisted.page = reactive({ url, props: { orielNavigation: { groups: nav } } });
    mounted.push(mount(OrielShell, { props, attachTo: document.body }));
}

const trigger = (label: string) => [...document.querySelectorAll<HTMLElement>('button[data-slot="sidebar-group-label"]')].find((node) => node.textContent?.includes(label));
const itemsIn = (hrefs: string[]) => hrefs.map((href) => document.querySelector(`a[data-slot="shell-item"][href="${href}"]`) !== null);

beforeEach(() => {
    localStorage.clear();
    document.cookie = "sidebar_state=; max-age=0; path=/";
    registerIcons({ briefcase: defineComponent({ render: () => h("svg", { "data-icon": "briefcase" }) }) });
});

afterEach(() => {
    mounted.splice(0).forEach((view) => view.unmount());
    localStorage.clear();
});

describe("a collapsible group", () => {
    it("draws a labelled group under a button with its icon, and leaves the ungrouped list and a fixed group bare", () => {
        shell();

        expect(trigger("Work")?.tagName).toBe("BUTTON");
        expect(trigger("Work")?.getAttribute("aria-expanded")).toBe("true");
        expect(trigger("Work")?.querySelector('[data-icon="briefcase"]')).not.toBeNull();
        expect(document.querySelectorAll('button[data-slot="sidebar-group-label"]')).toHaveLength(2);
        expect(trigger("Fixed")).toBeUndefined();
        expect(itemsIn(["/home", "/billing"])).toEqual([true, true]);
    });

    it("draws a chevron and no icon for a group that declares no icon, as an application with no NavigationGroup gets", () => {
        shell();

        expect(trigger("Admin")?.querySelectorAll("svg")).toHaveLength(1);
        expect(trigger("Admin")?.querySelector("svg")?.classList.contains("lucide-chevron-down")).toBe(true);
        expect(trigger("Work")?.querySelectorAll("svg")).toHaveLength(2);
    });

    it("closes on a click and opens again, and the content follows aria-controls", async () => {
        shell();
        const work = trigger("Work")!;

        await nextTick();

        expect(document.getElementById(work.getAttribute("aria-controls")!)?.querySelector('a[href="/projects"]')).not.toBeNull();

        work.click();
        await nextTick();
        await flushPromises();

        expect(trigger("Work")?.getAttribute("aria-expanded")).toBe("false");
        expect(itemsIn(["/projects", "/tasks"])).toEqual([false, false]);

        trigger("Work")?.click();
        await nextTick();
        await flushPromises();

        expect(itemsIn(["/projects", "/tasks"])).toEqual([true, true]);
    });

    it("writes what the reader toggled to storage, keyed by label", async () => {
        shell();
        trigger("Work")?.click();
        await nextTick();
        await flushPromises();
        await flushPromises();

        expect(JSON.parse(localStorage.getItem(STORAGE) ?? "{}")).toEqual({ Work: true });
    });
});

describe("the collapsed state", () => {
    it("is seeded by the server flag for a group the reader never toggled", () => {
        shell();

        expect(trigger("Admin")?.getAttribute("aria-expanded")).toBe("false");
        expect(itemsIn(["/users"])).toEqual([false]);
    });

    it("is read from storage on the first render, so a closed group never draws open", () => {
        localStorage.setItem(STORAGE, JSON.stringify({ Work: true }));
        shell();

        expect(trigger("Work")?.getAttribute("aria-expanded")).toBe("false");
        expect(itemsIn(["/projects"])).toEqual([false]);
    });

    it("lets a reader's open beat the server's collapsed flag", () => {
        localStorage.setItem(STORAGE, JSON.stringify({ Admin: false }));
        shell();

        expect(trigger("Admin")?.getAttribute("aria-expanded")).toBe("true");
        expect(itemsIn(["/users"])).toEqual([true]);
    });

    it("ignores storage for a group that is not collapsible", () => {
        localStorage.setItem(STORAGE, JSON.stringify({ Fixed: true }));
        shell();

        expect(itemsIn(["/billing"])).toEqual([true]);
    });

    it("does not open a collapsed group that holds the current item, as v5 does not", () => {
        shell("/users");

        expect(trigger("Admin")?.getAttribute("aria-expanded")).toBe("false");
        expect(itemsIn(["/users"])).toEqual([false]);
    });
});

describe("the icon rail and top navigation", () => {
    it("ignores collapse in the rail, where every item stays reachable", async () => {
        shell();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true }));
        await nextTick();
        await flushPromises();

        expect(document.querySelector('[data-slot="sidebar"]')?.getAttribute("data-state")).toBe("collapsed");
        expect(itemsIn(["/users", "/projects"])).toEqual([true, true]);
        expect(document.querySelectorAll('button[data-slot="sidebar-group-label"]')).toHaveLength(0);
    });

    it("draws top navigation groups as menus, with no collapsible group", () => {
        shell("/home", { topNavigation: true });

        expect(document.querySelectorAll('button[data-slot="sidebar-group-label"]')).toHaveLength(0);
        expect(document.querySelectorAll('[data-slot="shell-topbar-group"]').length).toBeGreaterThan(0);
    });
});

describe("a group's extra attribute bags", () => {
    const bagged: OrielNavigationGroup[] = [
        { label: "Work", extraSidebarAttributes: { "data-sidebar-flag": "yes", class: "featured-sidebar-group" }, extraTopbarAttributes: { "data-topbar-flag": "yes" }, items: [{ label: "Projects", url: "/projects" }] },
        { label: "Plain", items: [{ label: "Tasks", url: "/tasks" }] },
    ];

    it("binds the sidebar bag on the group's own element and never the topbar bag", () => {
        shell("/home", {}, bagged);

        const group = document.querySelector('[data-sidebar-flag="yes"]');

        expect(group?.getAttribute("data-slot")).toBe("sidebar-group");
        expect(group?.classList.contains("featured-sidebar-group")).toBe(true);
        expect(document.querySelectorAll("[data-sidebar-flag]")).toHaveLength(1);
        expect(document.querySelector("[data-topbar-flag]")).toBeNull();
    });

    it("binds the topbar bag on the group's element in the top navigation and never the sidebar bag", () => {
        shell("/home", { topNavigation: true }, bagged);

        const group = document.querySelector('[data-topbar-flag="yes"]');

        expect(group?.tagName).toBe("LI");
        expect(group?.querySelector('[data-slot="shell-topbar-group"]')?.textContent).toContain("Work");
        expect(document.querySelector("[data-sidebar-flag]")).toBeNull();
    });
});
