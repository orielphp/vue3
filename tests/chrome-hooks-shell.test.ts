import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

// The sidebar, top bar, user menu and global search hook points. happy-dom has no layout: the
// playground browser test measures the rail and the top bar.
const hoisted = vi.hoisted(() => ({ page: null as unknown as { url: string; component: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: vi.fn(), visit: vi.fn(), post: vi.fn(), on: vi.fn(() => () => undefined) },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        Link: define({ props: { href: { type: String, required: true } }, setup: (props, { slots }) => () => render("a", { href: props.href }, slots.default?.()) }),
        Head: define({ setup: () => () => null }),
        useForm: () => ({}),
    };
});

import { router } from "@inertiajs/vue3";
import { OrielShell } from "@/index";
import { useOrielModals } from "@/composables/orielModals";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import OrielShellUserMenu from "@/components/shell/OrielShellUserMenu.vue";

const text = (content: string) => ({ type: "text", key: content, props: { content } });
const action = (label: string) => ({ type: "action", key: label, props: { label, action: "/x" } });

const SIDEBAR = ["sidebar-start", "sidebar-logo-before", "sidebar-logo-after", "sidebar-nav-start", "sidebar-nav-end", "sidebar-footer"];
const TOPBAR = ["topbar-before", "topbar-after", "topbar-start", "topbar-end", "topbar-logo-before", "topbar-logo-after"];
const MENU = ["user-menu-before", "user-menu-after", "user-menu-profile-before", "user-menu-profile-after"];
const SEARCH = ["global-search-before", "global-search-after", "global-search-start", "global-search-end"];
const ALL = [...SIDEBAR, ...TOPBAR, ...MENU, ...SEARCH];

const navigation = { groups: [{ label: "Work", items: [{ label: "Nv Projects", url: "/nv-projects" }, { label: "Nv Clients", url: "/nv-clients" }] }] };
const ada = { name: "Ada Lovelace", items: [{ label: "Profile", url: "/profile" }], signOutUrl: "/logout" };

function page(points: string[]): void {
    hoisted.page = reactive({
        url: "/nv-projects",
        component: "OrielPage",
        props: {
            orielNavigation: navigation,
            regions: Object.fromEntries(points.map((point) => [`hook-${point}`, [point.includes("profile") ? action(`hook ${point}`) : text(`hook ${point}`)]])),
        },
    });
}

const mounted: { unmount: () => void }[] = [];

function shell(topNavigation: boolean, slots: Record<string, string> = {}, extra: Record<string, unknown> = {}) {
    const wrapper = mount(OrielShell, { props: { topNavigation, brandName: "Acme", homeUrl: "/", searchUrl: "/search", user: ada, appearance: "light", ...extra }, slots: { default: "<p>Page</p>", ...slots }, attachTo: document.body });

    mounted.push(wrapper);

    return wrapper;
}

// Drops the mounted shells, as a visit to another page would.
const reset = (): void => {
    useOrielModals().closeAll();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
};

const find = (point: string) => [...document.querySelectorAll("*")].filter((el) => el.children.length === 0 && el.textContent?.trim() === `hook ${point}`);
const one = (point: string): Element => {
    const found = find(point);

    expect(found, point).toHaveLength(1);

    return found[0]!;
};
const slot = (selector: string) => document.querySelector(selector)!;
const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

afterEach(reset);

describe("with no hook registered", () => {
    it.each([false, true])("draws nothing for any of the 20 points (top navigation %s)", (topNavigation) => {
        page([]);
        shell(topNavigation);

        expect(ALL.every((point) => find(point).length === 0)).toBe(true);
        expect(document.querySelector('[data-slot="hook-slot"]')).toBeNull();
    });
});

describe("the sidebar points", () => {
    it("draw in the sidebar around the brand, the navigation and the footer, hidden in the rail", () => {
        page(SIDEBAR);
        shell(false, { user: "<p>Footer user</p>" });

        const sidebar = slot('[data-slot="sidebar"]');
        const header = slot('[data-slot="sidebar-header"]');
        const nav = slot('[data-slot="shell-navigation"]');
        const brand = slot('[data-slot="shell-brand"]');

        expect(sidebar.contains(one("sidebar-start")) && !header.contains(one("sidebar-start"))).toBe(true);
        expect(before(one("sidebar-start"), header)).toBe(true);
        expect(header.contains(one("sidebar-logo-before")) && before(one("sidebar-logo-before"), brand)).toBe(true);
        expect(header.contains(one("sidebar-logo-after")) && before(brand, one("sidebar-logo-after"))).toBe(true);
        expect(nav.contains(one("sidebar-nav-start")) && before(one("sidebar-nav-start"), nav.querySelector('[data-slot="sidebar-group-label"]')!)).toBe(true);
        expect(nav.contains(one("sidebar-nav-end")) && before(nav.querySelector('[data-slot="shell-item"]:last-of-type') ?? nav, one("sidebar-nav-end"))).toBe(true);
        expect(sidebar.contains(one("sidebar-footer")) && before(slot('[data-slot="sidebar-footer"]'), one("sidebar-footer"))).toBe(true);

        for (const point of SIDEBAR) {
            expect(one(point).closest('[data-slot="hook-slot"]')!.className, point).toContain("group-data-[collapsible=icon]:hidden");
        }
    });

    it("are not drawn in top navigation mode on a desktop, where there is no sidebar", () => {
        page(SIDEBAR);
        shell(true);

        expect(SIDEBAR.every((point) => find(point).length === 0)).toBe(true);
    });
});

describe.each([["sidebar", false], ["top navigation", true]])("the top bar points in %s mode", (_label, topNavigation) => {
    it("draw around the bar and at its two ends", () => {
        page(["topbar-before", "topbar-after", "topbar-start", "topbar-end"]);
        shell(topNavigation);

        const bar = slot(topNavigation ? '[data-slot="shell-topbar"]' : '[data-slot="shell-header"]');

        expect(before(one("topbar-before"), bar) && !bar.contains(one("topbar-before"))).toBe(true);
        expect(before(bar, one("topbar-after")) && !bar.contains(one("topbar-after"))).toBe(true);
        expect(bar.contains(one("topbar-start")) && bar.contains(one("topbar-end"))).toBe(true);
        expect(before(one("topbar-start"), bar.querySelector('[data-slot="sidebar-trigger"], [data-slot="shell-brand"], [data-slot="shell-title"]')!)).toBe(true);
        expect(before(one("topbar-end"), one("topbar-after"))).toBe(true);
    });
});

describe("the top bar's logo points", () => {
    it("draw around the brand in top navigation mode only", () => {
        page(["topbar-logo-before", "topbar-logo-after"]);
        shell(true);

        const brand = slot('[data-slot="shell-topbar"] [data-slot="shell-brand"]');

        expect(before(one("topbar-logo-before"), brand) && before(brand, one("topbar-logo-after"))).toBe(true);
        expect(brand.contains(one("topbar-logo-before"))).toBe(false);

        reset();
        shell(false);

        expect(find("topbar-logo-before")).toHaveLength(0);
    });
});

describe("the user menu points", () => {
    it.each([false, true])("draw around the menu's trigger, and the profile points around its name (top navigation %s)", async (topNavigation) => {
        page(MENU);
        const wrapper = shell(topNavigation);
        const trigger = slot('[data-slot="shell-user-menu-trigger"]');

        expect(before(one("user-menu-before"), trigger) && before(trigger, one("user-menu-after"))).toBe(true);
        expect(find("user-menu-profile-before")).toHaveLength(0);

        await wrapper.findComponent(OrielShellUserMenu).findComponent(DropdownMenu).vm.$emit("update:open", true);
        await flushPromises();

        const menu = slot('[data-slot="shell-user-menu"]');
        const label = [...menu.children].find((child) => child.textContent?.trim() === "Ada Lovelace")!;
        const profileBefore = one("user-menu-profile-before").closest('[role="menuitem"]')!;
        const profileAfter = one("user-menu-profile-after").closest('[role="menuitem"]')!;

        expect(menu.contains(profileBefore) && menu.contains(profileAfter)).toBe(true);
        expect(before(profileBefore, label) && before(label, profileAfter)).toBe(true);
    });
});

describe("a user menu profile item", () => {
    it("fires through its own hook region and closes the menu", async () => {
        hoisted.page = reactive({
            url: "/nv-projects",
            component: "OrielPage",
            props: { orielNavigation: navigation, regions: { "hook-user-menu-profile-after": [{ type: "action", key: "bill", props: { label: "Billing", action: "/nv-projects?region=hook-user-menu-profile-after" } }] } },
        });
        const wrapper = shell(false);

        await wrapper.findComponent(OrielShellUserMenu).findComponent(DropdownMenu).vm.$emit("update:open", true);
        await flushPromises();

        const item = document.querySelector<HTMLElement>('[data-slot="shell-user-menu-hook-item"]')!;

        expect(item.getAttribute("role")).toBe("menuitem");
        item.click();
        await flushPromises();

        expect(router.visit).toHaveBeenCalledWith("/nv-projects?region=hook-user-menu-profile-after", expect.objectContaining({ method: "post" }));
        expect(document.querySelector('[data-slot="shell-user-menu"]')).toBeNull();
    });
});

describe("a user menu profile modal item", () => {
    it("opens its modal naming the hook's region, so the modal re-evaluates there", async () => {
        hoisted.page = reactive({
            url: "/nv-projects",
            component: "OrielPage",
            props: { orielNavigation: navigation, regions: { "hook-user-menu-profile-before": [{ type: "action", key: "note", props: { label: "Leave a note", action: "/x" }, children: [text("modal body")] }] } },
        });
        // No modal host: the stack is what is read, and drawing the form needs Inertia's real useForm.
        const wrapper = shell(false, {}, { mountHosts: false });

        await wrapper.findComponent(OrielShellUserMenu).findComponent(DropdownMenu).vm.$emit("update:open", true);
        await flushPromises();
        document.querySelector<HTMLElement>('[data-slot="shell-user-menu-hook-item"]')!.click();
        await flushPromises();

        expect(useOrielModals().stack.value.map((modal) => modal.region)).toEqual(["hook-user-menu-profile-before"]);
    });
});

describe("the global search points", () => {
    it.each([false, true])("draw around the field and inside its container (top navigation %s)", (topNavigation) => {
        page(SEARCH);
        shell(topNavigation);

        const search = slot('[data-slot="global-search"]');
        const container = search.parentElement!;

        expect(container.contains(one("global-search-start")) && container.contains(one("global-search-end"))).toBe(true);
        expect(before(one("global-search-start"), search) && before(search, one("global-search-end"))).toBe(true);
        expect(before(one("global-search-before"), container) && before(container, one("global-search-after"))).toBe(true);
        expect(container.contains(one("global-search-before"))).toBe(false);
    });
});

describe("a host that fills a shell slot", () => {
    it("loses the points drawn inside the slot's default content and keeps the ones outside it", () => {
        page(ALL.filter((point) => !point.includes("profile")));
        shell(true);

        // The positive control: with no slot, every point is drawn.
        expect(find("topbar-start")).toHaveLength(1);
        expect(find("global-search-start")).toHaveLength(1);
        expect(find("user-menu-before")).toHaveLength(1);
        reset();

        page(ALL.filter((point) => !point.includes("profile")));
        shell(true, { header: '<p data-test="own-header">Own header</p>' });

        for (const gone of ["topbar-start", "topbar-end", "topbar-logo-before", "topbar-logo-after", "global-search-before", "global-search-after", "global-search-start", "global-search-end", "user-menu-before", "user-menu-after"]) {
            expect(find(gone), gone).toHaveLength(0);
        }

        for (const kept of ["topbar-before", "topbar-after"]) {
            expect(find(kept), kept).toHaveLength(1);
        }

        reset();
        page(SEARCH);
        shell(false);
        expect(SEARCH.every((point) => find(point).length === 1)).toBe(true);
        reset();

        page(SEARCH);
        shell(false, { search: '<input data-test="own-search">' });

        expect(SEARCH.every((point) => find(point).length === 0)).toBe(true);
    });
});
