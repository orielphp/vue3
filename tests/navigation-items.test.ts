import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, reactive } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ADR-0181 S1: the item keys active, activeIcon and external, in the sidebar and the top bar.
const hoisted = vi.hoisted(() => ({ page: null as unknown as { url: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: vi.fn(), visit: vi.fn(), post: vi.fn(), delete: vi.fn() },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        Link: define({ props: { href: { type: String, required: true } }, setup: (props, { slots }) => () => render("a", { href: props.href, "data-inertia": "" }, slots.default?.()) }),
        Head: define({ setup: () => () => null }),
    };
});

import { OrielShell, isNavigationItemActive, registerIcons } from "@/index";
import { activeNavigationUrl } from "@/composables/orielNavigation";
import type { OrielNavigationGroup } from "@/index";

const groups: OrielNavigationGroup[] = [
    {
        label: "Work",
        items: [
            { label: "Reports", url: "/reports", icon: "chart-bar", activeIcon: "chart-pie" },
            { label: "Custom", url: "/reports/custom", active: false },
            { label: "Pinned", url: "/elsewhere", active: true },
            { label: "Status", url: "https://status.example.com", external: true },
        ],
    },
];

const mounted: VueWrapper[] = [];

function shell(url: string, props: Record<string, unknown> = {}, nav: OrielNavigationGroup[] = groups) {
    hoisted.page = reactive({ url, props: { orielNavigation: { groups: nav } } });
    mounted.push(mount(OrielShell, { props, attachTo: document.body }));
}

const items = () => [...document.querySelectorAll<HTMLElement>('[data-slot="shell-item"]')];
const current = () => items().filter((item) => item.getAttribute("aria-current") === "page").map((item) => item.getAttribute("href"));

beforeEach(() => {
    registerIcons({
        "chart-bar": defineComponent({ render: () => h("svg", { "data-icon": "chart-bar" }) }),
        "chart-pie": defineComponent({ render: () => h("svg", { "data-icon": "chart-pie" }) }),
    });
});

afterEach(() => {
    mounted.splice(0).forEach((view) => view.unmount());
});

describe("activeNavigationUrl", () => {
    it("leaves an item with a server answer out of the prefix match", () => {
        expect(activeNavigationUrl(groups, "/reports/custom/1")).toBe("/reports");
    });
});

describe("isNavigationItemActive", () => {
    it("is exported for a host that draws its own chrome, and answers the server's key before the url", () => {
        expect(isNavigationItemActive({ label: "A", url: "/a", active: false }, "/a")).toBe(false);
        expect(isNavigationItemActive({ label: "A", url: "/a", active: true }, "/b")).toBe(true);
        expect(isNavigationItemActive({ label: "A", url: "/a" }, "/a")).toBe(true);
    });
});

describe("item active key", () => {
    it("marks an item active exactly when the server said so, and the prefix rule marks the rest", () => {
        shell("/reports/custom");

        expect(current()).toEqual(["/reports", "/elsewhere"]);
    });

    it("is not active on its own url when the server said false", () => {
        shell("/reports/custom/4");

        expect(current()).not.toContain("/reports/custom");
    });
});

describe("active icon", () => {
    it("draws the active icon on an active item only", () => {
        shell("/reports");

        expect(document.querySelector('[data-icon="chart-pie"]')).not.toBeNull();
        expect(document.querySelector('[data-icon="chart-bar"]')).toBeNull();

        mounted.splice(0).forEach((view) => view.unmount());
        shell("/elsewhere", {}, [{ label: "Work", items: [groups[0]!.items[0]!] }]);

        expect(document.querySelector('[data-icon="chart-bar"]')).not.toBeNull();
        expect(document.querySelector('[data-icon="chart-pie"]')).toBeNull();
    });
});

describe("external item", () => {
    it("is a plain anchor opening a new tab, never an Inertia visit", () => {
        shell("/reports");
        const link = items().find((item) => item.getAttribute("href") === "https://status.example.com");

        expect(link?.tagName).toBe("A");
        expect(link?.getAttribute("href")).toBe("https://status.example.com");
        expect(link?.getAttribute("target")).toBe("_blank");
        expect(link?.getAttribute("rel")).toBe("noopener");
        expect(link?.hasAttribute("data-inertia")).toBe(false);
        expect(items().find((item) => item.getAttribute("href") === "/reports")?.hasAttribute("data-inertia")).toBe(true);
    });

    it("still refuses a script url", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        shell("/", {}, [{ items: [{ label: "Bad", url: "javascript:alert(1)", external: true }] }]);

        expect(items()[0]?.getAttribute("href")).toBeNull();
        warn.mockRestore();
    });
});

describe("top navigation", () => {
    it("applies the same active key, active icon and external anchor to a link in the bar", () => {
        shell("/elsewhere", { topNavigation: true }, [{ items: [...groups[0]!.items] }]);
        const bar = document.querySelector('[data-slot="shell-topbar-navigation"]')!;
        const link = (href: string) => bar.querySelector<HTMLElement>(`[href="${href}"]`)!;

        expect(link("/reports").getAttribute("aria-current")).toBeNull();
        expect(link("/reports").querySelector('[data-icon="chart-bar"]')).not.toBeNull();
        expect(link("/elsewhere").getAttribute("aria-current")).toBe("page");
        expect(link("/reports/custom").getAttribute("aria-current")).toBeNull();
        expect(link("https://status.example.com").getAttribute("target")).toBe("_blank");
        expect(link("https://status.example.com").hasAttribute("data-inertia")).toBe(false);
    });
});
