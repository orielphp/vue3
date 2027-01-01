import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, reactive } from "vue";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

// OrielShell (ADR-0154 stage 2). happy-dom is not Chromium: focus, activation, layout and the
// sheet's focus trap are re-proven by the playground browser tests.
const hoisted = vi.hoisted(() => ({
    page: null as unknown as { url: string; props: Record<string, unknown> },
    post: vi.fn(),
    delete: vi.fn(),
    reload: vi.fn(),
    visit: vi.fn(),
}));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: hoisted.reload, visit: hoisted.visit, post: hoisted.post, delete: hoisted.delete },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        // Inertia's Link draws an anchor carrying its attributes; the visit itself is not under test.
        Link: define({ props: { href: { type: String, required: true } }, setup: (props, { slots }) => () => render("a", { href: props.href }, slots.default?.()) }),
        Head: define({ setup: () => () => null }),
    };
});

import { OrielShell, registerIcons } from "@/index";
import type { OrielBreadcrumb } from "@/index";
import OrielGlobalSearch from "@/components/OrielGlobalSearch.vue";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { consoleSpies } from "./console-guard";

const navigation = {
    groups: [
        { items: [{ label: "Nv Dashboard", url: "/nv-dashboard", icon: "layout-dashboard" }] },
        {
            label: "Work",
            items: [
                { label: "Nv Projects", url: "/nv-projects", icon: "folder-kanban", badge: { value: "12" } },
                { label: "Nv Clients", url: "/nv-clients", badge: { value: "3", color: "warning" } },
                { label: "Nv Archive", url: "/nv-archive" },
            ],
        },
    ],
};

const trail = [{ label: "Bc Projects", url: "/bc-projects" }, { label: "Apollo", url: "/bc-projects/1" }, { label: "Edit" }];

let wrapper: VueWrapper | undefined;

function shell(props: Record<string, unknown> = {}, slots: Record<string, string> = {}, pageProps: Record<string, unknown> = { orielNavigation: navigation, orielBreadcrumbs: trail }, url = "/nv-projects/1/edit") {
    hoisted.page = reactive({ url, props: pageProps });
    wrapper = mount(OrielShell, { props, slots, attachTo: document.body });

    return wrapper;
}

const sidebarState = () => document.querySelector('[data-slot="sidebar"]')?.getAttribute("data-state");
const chord = (target: EventTarget, key = "b", init: KeyboardEventInit = { ctrlKey: true }) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
const field = () => document.querySelector<HTMLInputElement>('[data-slot="global-search-input"]');

beforeEach(() => {
    document.cookie = "sidebar_state=; max-age=0; path=/";
    registerIcons({
        "layout-dashboard": defineComponent({ render: () => h("svg", { "data-icon": "layout-dashboard" }) }),
        "folder-kanban": defineComponent({ render: () => h("svg", { "data-icon": "folder-kanban" }) }),
    });
});

afterEach(() => {
    wrapper = undefined;
});

describe("OrielShell with no data", () => {
    // A flex item's min-width is its content's by default, so a wide table grew the panel past the
    // viewport and scrolled the whole page sideways in the playground.
    it("lets the panel shrink below its content's width, so wide content scrolls inside it", () => {
        expect(shell().get('[data-slot="sidebar-inset"]').classes()).toContain("min-w-0");
    });

    it("renders with neither prop present", () => {
        const view = shell({}, {}, {});

        expect(view.get('nav[aria-label="Main"]').findAll('[data-slot="shell-item"]')).toHaveLength(0);
        expect(view.find('nav[aria-label="Breadcrumb"]').exists()).toBe(false);
        expect(view.find("main").exists()).toBe(true);
    });
});

describe("navigation", () => {
    it("draws groups and items in the order sent, never re-sorted", () => {
        const view = shell();

        expect(view.findAll('[data-slot="sidebar-group-label"]').map((label) => label.text())).toEqual(["Work"]);
        expect(view.findAll('[data-slot="shell-item"]').map((item) => item.findAll("span").at(-1)!.text())).toEqual(["Nv Dashboard", "Nv Projects", "Nv Clients", "Nv Archive"]);
    });

    // Upstream's text-sidebar-foreground/70 measured 4.26:1 on the light sidebar in the playground
    // (axe, serious), and the brand subtitle 4.16:1 on the hovered row.
    it("draws group labels and the brand subtitle in colours that keep 4.5:1 on the sidebar and the hovered row", () => {
        const view = shell({ brandName: "Acme", brandSubtitle: "Admin" });

        expect(view.get('[data-slot="sidebar-group-label"]').classes()).toContain("text-muted-foreground");
        expect(view.get('[data-slot="sidebar-group-label"]').classes()).not.toContain("text-sidebar-foreground/70");
        expect(view.get('[data-slot="shell-brand"] .text-xs').classes()).toEqual(expect.arrayContaining(["text-muted-foreground", "group-hover/menu-button:text-sidebar-accent-foreground"]));
    });

    it("marks exactly one item current, by the longest prefix", () => {
        const current = shell().findAll('[aria-current="page"][data-slot="shell-item"]');

        expect(current).toHaveLength(1);
        expect(current[0]!.attributes("href")).toBe("/nv-projects");
        expect(current[0]!.attributes("data-active")).toBeDefined();
    });

    it("marks none on a page no item prefixes, beside the page above that marks one", () => {
        expect(shell({}, {}, { orielNavigation: navigation }, "/elsewhere").findAll('[aria-current="page"][data-slot="shell-item"]')).toHaveLength(0);
    });

    it("names a badged item with its badge and leaves an unbadged one its label", () => {
        const items = shell().findAll('[data-slot="shell-item"]');

        expect(items[1]!.attributes("aria-label")).toBe("Nv Projects, 12");
        expect(items[2]!.attributes("aria-label")).toBe("Nv Clients, 3");
        expect(items[0]!.attributes("aria-label")).toBeUndefined();
        expect(shell().findAll('[data-slot="shell-item-badge"]').map((badge) => badge.text())).toEqual(["12", "3"]);
    });

    it("draws no badge for a blank value, as v5 asks filled(), beside a zero it draws", () => {
        const items = [
            { label: "Empty", url: "/empty", badge: { value: "" } },
            { label: "Spaces", url: "/spaces", badge: { value: "  " } },
            { label: "Zero", url: "/zero", badge: { value: "0" } },
        ];
        const view = shell({ navigation: [{ items }] });

        expect(view.findAll('[data-slot="shell-item"]').map((item) => item.attributes("aria-label"))).toEqual([undefined, undefined, "Zero, 0"]);
        expect(view.findAll('[data-slot="shell-item-badge"]').map((badge) => badge.text())).toEqual(["0"]);
    });

    it("describes a badged item with its tooltip and draws a hover trigger on the badge, beside items whose badge has none", async () => {
        const items = [
            { label: "Inbox", url: "/inbox", badge: { value: "3", tooltip: "Unread messages" } },
            { label: "Drafts", url: "/drafts", badge: { value: "2" } },
            { label: "Sent", url: "/sent", badge: { value: "1", tooltip: "  " } },
        ];
        const view = shell({ navigation: [{ items }] });
        const [inbox, drafts, sent] = view.findAll('[data-slot="shell-item"]');

        expect(inbox!.attributes("aria-label")).toBe("Inbox, 3");
        expect(document.getElementById(inbox!.attributes("aria-describedby")!)?.textContent).toBe("Unread messages");
        expect(view.findAll('[data-slot="shell-item-badge-tooltip"]')).toHaveLength(1);
        expect(inbox!.find('[data-slot="shell-item-badge-tooltip"]').exists()).toBe(true);
        for (const item of [drafts!, sent!]) {
            expect(item.attributes("aria-describedby")).toBeUndefined();
        }
        expect(drafts!.attributes("aria-label")).toBe("Drafts, 2");

        inbox!.get('[data-slot="shell-item-badge-tooltip"]').element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
        // The provider's open delay is 0ms, a timer.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await flushPromises();
        expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain("Unread messages");

        wrapper!.unmount();
        // The rail hides the badge, but the description stays on the link.
        const rail = shell({ navigation: [{ items }], defaultOpen: false }).get('[data-slot="shell-item"]');
        expect(document.getElementById(rail.attributes("aria-describedby")!)?.textContent).toBe("Unread messages");
    });

    it("tints a coloured badge and leaves an uncoloured one neutral", () => {
        const [neutral, warning] = shell().findAll('[data-slot="shell-item-badge"]');

        expect(neutral!.classes()).toContain("bg-sidebar-foreground/9");
        expect(warning!.classes()).toContain("bg-warning/10");
    });

    it("centres both badge kinds in the sheet's 44px item", () => {
        const badges = shell().findAll('[data-slot="shell-item-badge"]');

        expect(badges.map((badge) => badge.classes().includes("max-md:peer-data-[size=default]/menu-button:top-3"))).toEqual([true, true]);
    });

    it("resolves a registered icon and draws the label's first letter for an unknown or absent one", async () => {
        const items = shell().findAll('[data-slot="shell-item"]');

        expect(items[0]!.find('[data-icon="layout-dashboard"]').exists()).toBe(true);
        expect(items[0]!.find('[data-slot="shell-item-letter"]').exists()).toBe(false);
        expect(items[2]!.get('[data-slot="shell-item-letter"]').text()).toBe("N");
        expect(items[3]!.get('[data-slot="shell-item-letter"]').text()).toBe("N");

        const unknown = shell({ navigation: [{ items: [{ label: "Nv Archive", url: "/nv-archive", icon: "no-such-icon" }] }] }).get('[data-slot="shell-item"]');
        await flushPromises();
        expect(unknown.get('[data-slot="shell-item-letter"]').text()).toBe("N");
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown icon "no-such-icon"'));
        consoleSpies.warn.mockClear();
    });

    it("keeps the iconless item's letter in the layout when expanded, so its label lines up, and shows it only in the rail", () => {
        const letter = shell().findAll('[data-slot="shell-item"]')[2]!.get('[data-slot="shell-item-letter"]');

        expect(letter.attributes("aria-hidden")).toBe("true");
        expect(letter.classes()).toEqual(expect.arrayContaining(["flex", "size-4", "invisible", "group-data-[collapsible=icon]:visible"]));
        expect(letter.classes()).not.toContain("hidden");
    });

    it("takes the navigation and breadcrumbs props over the page's", () => {
        const view = shell({ navigation: [{ items: [{ label: "Own", url: "/nv-projects" }] }], breadcrumbs: [{ label: "Own crumb" }] });

        expect(view.findAll('[data-slot="shell-item"]').map((item) => item.findAll("span").at(-1)!.text())).toEqual(["Own"]);
        expect(view.get('[aria-current="page"][data-slot="shell-item"]').attributes("href")).toBe("/nv-projects");
        expect(view.get('nav[aria-label="Breadcrumb"]').text()).toBe("Own crumb");
    });
});

describe("breadcrumbs", () => {
    it("links the ancestors and marks the last current", () => {
        const crumbs = shell().get('nav[aria-label="Breadcrumb"]');

        expect(crumbs.findAll("a").map((link) => [link.text(), link.attributes("href")])).toEqual([
            ["Bc Projects", "/bc-projects"],
            ["Apollo", "/bc-projects/1"],
        ]);
        expect(crumbs.get('[aria-current="page"]').text()).toBe("Edit");
        expect(crumbs.findAll('[data-slot="breadcrumb-separator"]').every((separator) => separator.attributes("aria-hidden") === "true")).toBe(true);
    });

    it("draws the header divider only before a trail", () => {
        expect(shell().find('[data-slot="shell-header"] [data-slot="separator"]').exists()).toBe(true);
        wrapper!.unmount();

        const empty = shell({}, {}, { orielNavigation: navigation, orielBreadcrumbs: [] });
        expect(empty.find('[data-slot="shell-header"] [data-slot="separator"]').exists()).toBe(false);
        wrapper!.unmount();

        const slotted = shell({}, { breadcrumbs: '<span data-test="own-trail">Own</span>' }, { orielNavigation: navigation, orielBreadcrumbs: [] });
        expect(slotted.find('[data-slot="shell-header"] [data-slot="separator"]').exists()).toBe(true);
    });
});

describe("slots", () => {
    it("renders every slot in its place", () => {
        const view = shell(
            { searchUrl: "/search" },
            {
                default: '<p data-test="content">Page</p>',
                brand: '<span data-test="brand">B</span>',
                search: '<div data-test="search">S</div>',
                user: '<template #user="{ collapsed, isMobile }"><div data-test="user">{{ collapsed }} {{ isMobile }}</div></template>',
                bell: '<button data-test="bell">Bell</button>',
                breadcrumbs: '<template #breadcrumbs="{ breadcrumbs }"><div data-test="trail">{{ breadcrumbs.length }}</div></template>',
            },
        );

        expect(view.get('[data-slot="shell-content"] [data-test="content"]').text()).toBe("Page");
        expect(view.find('[data-slot="shell-brand"] [data-test="brand"]').exists()).toBe(true);
        expect(view.find('[data-slot="sidebar-header"] [data-test="search"]').exists()).toBe(true);
        expect(view.find('[data-slot="global-search"]').exists()).toBe(false);
        expect(view.get('[data-slot="sidebar-footer"] [data-test="user"]').text()).toBe("false false");
        expect(view.find('[data-slot="shell-header"] [data-test="bell"]').exists()).toBe(true);
        expect(view.get('[data-test="trail"]').text()).toBe("3");
        expect(view.find('nav[aria-label="Breadcrumb"]').exists()).toBe(false);
    });

    it("draws the default brand, search and trail when their slots are empty, and no user row", () => {
        const view = shell({ brandName: "Acme", brandSubtitle: "Admin", searchUrl: "/search" });

        expect(view.get('[data-slot="shell-brand"]').text()).toContain("Acme");
        expect(view.get('[data-slot="shell-brand"]').attributes("href")).toBe("/");
        expect(view.find('[data-slot="global-search"]').exists()).toBe(true);
        expect(view.find('nav[aria-label="Breadcrumb"]').exists()).toBe(true);
        expect(view.find('[data-slot="sidebar-footer"]').exists()).toBe(false);
    });

    it("draws no brand link with neither a brand name nor a brand slot, beside the two that draw one", () => {
        const brandText = (props: Record<string, unknown>, slots: Record<string, string> = {}) => {
            const text = shell(props, slots).find('[data-slot="shell-brand"]');
            const found = text.exists() ? text.text() : null;
            wrapper!.unmount();
            wrapper = undefined;

            return found;
        };

        expect(brandText({})).toBeNull();
        expect(brandText({ brandName: "Oriel" })).toContain("Oriel");
        expect(brandText({}, { brand: "<span>B</span>" })).toBe("B");
    });

    it("types the user and breadcrumbs slot props in the published contract", () => {
        type Slots = InstanceType<typeof OrielShell>["$slots"];

        expectTypeOf<Parameters<NonNullable<Slots["user"]>>[0]>().toEqualTypeOf<{ collapsed: boolean; isMobile: boolean }>();
        expectTypeOf<Parameters<NonNullable<Slots["breadcrumbs"]>>[0]>().toEqualTypeOf<{ breadcrumbs: OrielBreadcrumb[] }>();
    });

    it("replaces the whole header row with the header slot", () => {
        const view = shell({}, { header: '<div data-test="header">H</div>' });

        expect(view.get('[data-slot="shell-header"]').text()).toBe("H");
        expect(view.find('[data-slot="sidebar-trigger"]').exists()).toBe(false);
    });

    it("passes collapsed to the user slot in the rail", async () => {
        const view = shell({ defaultOpen: false }, { user: '<template #user="{ collapsed }"><i data-test="user">{{ collapsed }}</i></template>' });

        expect(view.get('[data-test="user"]').text()).toBe("true");
    });
});

describe("the sidebar shortcut (D8)", () => {
    it("runs in an environment that implements isContentEditable", () => {
        const editable = document.createElement("div");
        editable.contentEditable = "true";
        document.body.append(editable);

        expect(editable.isContentEditable).toBe(true);
    });

    it.each([{ ctrlKey: true }, { metaKey: true }])("toggles the sidebar on %o plus B from the body", async (modifier) => {
        shell();
        expect(sidebarState()).toBe("expanded");

        chord(document.body, "b", modifier);
        await nextTick();

        expect(sidebarState()).toBe("collapsed");
    });

    it.each([
        ["an input", () => document.createElement("input")],
        ["a textarea", () => document.createElement("textarea")],
        ["a select", () => document.createElement("select")],
        [
            "a contenteditable",
            () => {
                const element = document.createElement("div");
                element.contentEditable = "true";

                return element;
            },
        ],
    ])("leaves Ctrl+B and Cmd+B to %s", async (_name, create) => {
        shell();
        const target = create();
        document.body.append(target);

        for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
            chord(target, "b", modifier);
            await nextTick();

            expect(sidebarState()).toBe("expanded");
        }
    });

    it("removes its listeners on unmount", () => {
        const added = vi.spyOn(document, "addEventListener");
        const removed = vi.spyOn(document, "removeEventListener");
        shell();
        const keydown = added.mock.calls.filter(([type]) => type === "keydown").map(([, listener]) => listener);
        wrapper!.unmount();
        wrapper = undefined;

        expect(keydown.length).toBeGreaterThan(0);
        expect(keydown.every((listener) => removed.mock.calls.some(([type, other]) => type === "keydown" && other === listener))).toBe(true);
        added.mockRestore();
        removed.mockRestore();
    });
});

describe("the search shortcut (Q8 b)", () => {
    const bindings = () => wrapper!.findComponent(OrielGlobalSearch).props("keyBindings");

    it("passes Cmd+K and Ctrl+K by default, the host's own list, or none", () => {
        shell({ searchUrl: "/search" });
        expect(bindings()).toEqual(["meta+k", "ctrl+k"]);
        wrapper!.unmount();

        shell({ searchUrl: "/search", search: { keyBindings: ["mod+/"] } });
        expect(bindings()).toEqual(["mod+/"]);
        wrapper!.unmount();

        shell({ searchUrl: "/search", search: { keyBindings: [] } });
        expect(bindings()).toEqual([]);
    });

    it("draws the hint by default and passes the rest through", () => {
        shell({ searchUrl: "/search", search: { label: "Find", placeholder: "Find…" } });
        const search = wrapper!.findComponent(OrielGlobalSearch);

        expect(search.props("keyBindingSuffix")).toBe(true);
        expect(search.props("label")).toBe("Find");
        expect(search.props("resultsMinWidth")).toBe("calc(var(--spacing) * 96)");
    });

    it("focuses the field on Ctrl+K while it is mounted", async () => {
        shell({ searchUrl: "/search" });

        chord(document.body, "k");
        await nextTick();

        expect(document.activeElement).toBe(field());
    });

    it("draws a rail button in place of the field, which expands the sidebar and focuses it (Q13)", async () => {
        const view = shell({ searchUrl: "/search", defaultOpen: false });
        expect(field()).toBeNull();

        await view.get('[data-slot="shell-rail-search"]').trigger("click");
        await flushPromises();
        await nextTick();

        expect(sidebarState()).toBe("expanded");
        expect(document.activeElement).toBe(field());
    });

    it("expands and focuses on Ctrl+K in the rail", async () => {
        shell({ searchUrl: "/search", defaultOpen: false });

        chord(document.body, "k");
        await flushPromises();
        await nextTick();

        expect(sidebarState()).toBe("expanded");
        expect(document.activeElement).toBe(field());
    });

    it("stays shut in the rail when a field already used Ctrl+K, beside the open above (S1)", async () => {
        shell({ searchUrl: "/search", defaultOpen: false });
        const editor = document.createElement("textarea");
        document.body.append(editor);
        editor.addEventListener("keydown", (event) => event.preventDefault());

        chord(editor, "k");
        await flushPromises();

        expect(sidebarState()).toBe("collapsed");
        expect(field()).toBeNull();
    });

    it("claims nothing when the host clears the bindings", async () => {
        shell({ searchUrl: "/search", defaultOpen: false, search: { keyBindings: [] } });

        chord(document.body, "k");
        await flushPromises();

        expect(sidebarState()).toBe("collapsed");
    });
});

describe("the theme button (ADR-0169 amendment 2026-11-30)", () => {
    const button = () => wrapper!.get('[data-slot="shell-theme-switcher"]');

    it("is absent without appearance, and one button with it, in either state", () => {
        shell();
        expect(wrapper!.find('[data-slot="shell-theme-switcher"]').exists()).toBe(false);
        wrapper!.unmount();

        shell({ appearance: "light" });
        expect(wrapper!.findAll('[data-slot="shell-theme-switcher"]')).toHaveLength(1);
        expect(button().element.tagName).toBe("BUTTON");
        expect(wrapper!.find('input[type="radio"]').exists()).toBe(false);
        wrapper!.unmount();

        shell({ appearance: "light", user: { name: "Ada" } });
        expect(wrapper!.findAll('[data-slot="shell-theme-switcher"]')).toHaveLength(1);
    });

    it.each([
        ["light", "sun", "Theme: Light, Enable dark theme", "dark"],
        ["dark", "moon", "Theme: Dark, Enable system theme", "system"],
        ["system", "monitor", "Theme: System, Enable light theme", "light"],
    ] as const)("in %s draws the %s icon, is named %j and a press emits %s", async (appearance, icon, name, next) => {
        shell({ appearance });

        expect(button().attributes("aria-label")).toBe(name);
        expect(button().find(`svg.lucide-${icon}`).exists()).toBe(true);
        expect(wrapper!.get('[data-slot="shell-theme-status"]').text()).toBe("");

        await button().trigger("click");
        expect(wrapper!.emitted("update:appearance")).toEqual([[next]]);
    });

    it("cycles light, dark, system and back to light under v-model, announcing the new mode", async () => {
        const host = defineComponent({
            setup: () => {
                const state = reactive({ appearance: "light" as "light" | "dark" | "system" });

                return () => h(OrielShell, { appearance: state.appearance, "onUpdate:appearance": (value: "light" | "dark" | "system") => (state.appearance = value) });
            },
        });
        hoisted.page = reactive({ url: "/", props: { orielNavigation: navigation, orielBreadcrumbs: [] } });
        wrapper = mount(host, { attachTo: document.body });

        const seen: (string | undefined)[] = [];
        for (let press = 0; press < 3; press++) {
            await button().trigger("click");
            seen.push(button().attributes("data-appearance"));
            expect(wrapper.get('[data-slot="shell-theme-status"]').attributes("role")).toBe("status");
        }

        expect(seen).toEqual(["dark", "system", "light"]);
        expect(wrapper.get('[data-slot="shell-theme-status"]').text()).toBe("Theme: Light");
    });
});


const sidebarCookie = () => document.cookie.match(/sidebar_state=(\w+)/)?.[1];

describe("the sidebar_state cookie", () => {
    // A host that passes `open` and listens to `update:open` owns the value, so the provider's own
    // model still holds the old one while the cookie is written. The cookie records the value set.
    const controlled = (open: boolean) => {
        const view = shell({ open, "onUpdate:open": (next: boolean) => view.setProps({ open: next }) });

        return view;
    };

    it("records the new state on each click of a controlled shell's trigger", async () => {
        const view = controlled(true);
        const trigger = view.get('[data-slot="sidebar-trigger"]');

        await trigger.trigger("click");
        expect(sidebarState()).toBe("collapsed");
        expect(sidebarCookie()).toBe("false");

        await trigger.trigger("click");
        expect(sidebarState()).toBe("expanded");
        expect(sidebarCookie()).toBe("true");
    });

    it("records the new state on the keyboard shortcut of a controlled shell", async () => {
        controlled(false);

        chord(document.body);
        await nextTick();
        expect(sidebarState()).toBe("expanded");
        expect(sidebarCookie()).toBe("true");

        chord(document.body);
        await nextTick();
        expect(sidebarCookie()).toBe("false");
    });

    it("records the new state on each click of an uncontrolled shell's trigger", async () => {
        const trigger = shell().get('[data-slot="sidebar-trigger"]');

        await trigger.trigger("click");
        expect(sidebarCookie()).toBe("false");

        await trigger.trigger("click");
        expect(sidebarCookie()).toBe("true");
    });
});

describe("the hosts", () => {
    const stubs = { OrielModalHost: { name: "OrielModalHost", render: () => h("i", { "data-test": "modal-host" }) }, OrielToaster: { name: "OrielToaster", props: ["theme"], render: () => h("i", { "data-test": "toaster" }) } };

    function mountWith(props: Record<string, unknown>) {
        hoisted.page = reactive({ url: "/", props: {} });
        wrapper = mount(OrielShell, { props, attachTo: document.body, global: { stubs } });

        return wrapper;
    }

    it("mounts the modal host and toaster once by default", () => {
        mountWith({});

        expect(document.querySelectorAll('[data-test="modal-host"]')).toHaveLength(1);
        expect(document.querySelectorAll('[data-test="toaster"]')).toHaveLength(1);
    });

    it("mounts neither with mountHosts false", () => {
        mountWith({ mountHosts: false });

        expect(document.querySelectorAll('[data-test="modal-host"], [data-test="toaster"]')).toHaveLength(0);
    });

    it("passes the resolved appearance to the toaster", () => {
        expect(mountWith({ appearance: "dark" }).findComponent({ name: "OrielToaster" }).props("theme")).toBe("dark");
    });
});

describe("chrome and accessibility", () => {
    it("passes the variant to the plain sidebar", () => {
        shell({ variant: "sidebar" });
        expect(document.querySelector('[data-slot="sidebar"]')?.getAttribute("data-variant")).toBe("sidebar");
        wrapper!.unmount();

        shell();
        expect(document.querySelector('[data-slot="sidebar"]')?.getAttribute("data-variant")).toBe("inset");
    });

    it("holds the brand, the navigation and the user slot in one complementary landmark", () => {
        const view = shell({ brandName: "Acme", searchUrl: "/search" }, { user: "<p data-test='user'>Ada</p>" });
        const landmark = view.get('[role="complementary"]');

        for (const part of ['[data-slot="sidebar-header"]', '[data-slot="shell-navigation"]', '[data-slot="sidebar-footer"]']) {
            expect(landmark.find(part).exists()).toBe(true);
        }

        expect(landmark.find("main").exists()).toBe(false);
    });

    it("names the trigger's state and the element it controls", async () => {
        const view = shell();
        const trigger = view.get('[data-slot="sidebar-trigger"]');

        expect(trigger.attributes("aria-expanded")).toBe("true");
        expect(document.getElementById(trigger.attributes("aria-controls")!)?.getAttribute("data-slot")).toBe("sidebar-container");
        await trigger.trigger("click");
        expect(trigger.attributes("aria-expanded")).toBe("false");
    });

    it("puts the skip link first, and moves focus to main", async () => {
        const view = shell({ brandName: "Acme" });
        const skip = view.get('[data-slot="shell-skip-link"]');

        expect(document.querySelector("a, button, input")).toBe(skip.element);
        await skip.trigger("click");
        expect(document.activeElement).toBe(view.get("main").element);
    });

    it("makes every item a tooltip trigger carrying its label, for the rail", () => {
        shell();

        expect([...document.querySelectorAll('[data-slot="shell-item"]')].every((item) => item.hasAttribute("data-state"))).toBe(true);
    });

    it("names the trigger Toggle Sidebar by default, and by the toggleSidebar label when the host gives one", () => {
        expect(shell().get('[data-slot="sidebar-trigger"]').attributes("aria-label")).toBe("Toggle Sidebar");
        wrapper!.unmount();
        expect(shell({ labels: { toggleSidebar: "Seitenleiste umschalten" } }).get('[data-slot="sidebar-trigger"]').attributes("aria-label")).toBe("Seitenleiste umschalten");
    });

    it("overrides every named string through labels", async () => {
        const labels = { main: "Haupt", breadcrumb: "Pfad", skipToContent: "Zum Inhalt", theme: "Farbschema", dark: "Dunkel aktivieren", lightMode: "Hell", closeSidebar: "Schliessen", search: "Suche" };
        const view = shell({ labels, appearance: "light", searchUrl: "/search", defaultOpen: false });

        expect(view.find('nav[aria-label="Haupt"]').exists()).toBe(true);
        expect(view.find('nav[aria-label="Pfad"]').exists()).toBe(true);
        expect(view.get('[data-slot="shell-skip-link"]').text()).toBe("Zum Inhalt");
        expect(view.get('[data-slot="shell-theme-switcher"]').attributes("aria-label")).toBe("Farbschema: Hell, Dunkel aktivieren");
        expect(view.get('[data-slot="shell-rail-search"]').text()).toBe("Suche");
    });
});

describe("on a phone", () => {
    beforeEach(() => {
        vi.stubGlobal("matchMedia", (query: string) => ({
            matches: query.includes("max-width: 767px"),
            media: query,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            addListener: () => undefined,
            removeListener: () => undefined,
        }));
    });

    afterEach(() => vi.unstubAllGlobals());

    const dialog = () => document.querySelector('[role="dialog"]');

    it("keeps the search results inside the sheet, with no desktop minimum width", async () => {
        const view = shell({ searchUrl: "/search" });
        await view.get('[data-slot="sidebar-trigger"]').trigger("click");
        await flushPromises();

        const search = view.findComponent(OrielGlobalSearch);
        expect(search.exists()).toBe(true);
        expect(search.props("resultsMinWidth")).toBeUndefined();
    });

    it("shows the page title in place of the breadcrumbs", () => {
        const view = shell({}, {}, { orielNavigation: navigation, orielBreadcrumbs: trail, title: "Edit Apollo" });

        expect(view.get('[data-slot="shell-title"]').text()).toBe("Edit Apollo");
        expect(view.find('nav[aria-label="Breadcrumb"]').exists()).toBe(false);
    });

    it("opens the sheet from the trigger, flips aria-expanded, and closes it from the named close button", async () => {
        const view = shell({ labels: { closeSidebar: "Schliessen" } });
        const trigger = view.get('[data-slot="sidebar-trigger"]');
        expect(trigger.attributes("aria-expanded")).toBe("false");
        expect(trigger.attributes("aria-controls")).toBeUndefined();
        expect(dialog()).toBeNull();

        await trigger.trigger("click");
        await flushPromises();

        expect(trigger.attributes("aria-expanded")).toBe("true");
        expect(dialog()).not.toBeNull();
        const close = document.querySelector<HTMLButtonElement>('[data-slot="shell-close"]')!;
        expect(close.getAttribute("aria-label")).toBe("Schliessen");

        close.click();
        await flushPromises();
        expect(trigger.attributes("aria-expanded")).toBe("false");
    });

    it("closes the sheet when a link is followed", async () => {
        const view = shell();
        await view.get('[data-slot="sidebar-trigger"]').trigger("click");
        await flushPromises();

        document.querySelector<HTMLAnchorElement>('[data-slot="shell-item"]')!.click();
        await flushPromises();

        expect(view.get('[data-slot="sidebar-trigger"]').attributes("aria-expanded")).toBe("false");
    });

    it("opens the sheet and focuses the field from the header's search button (Q14)", async () => {
        const view = shell({ searchUrl: "/search" });
        expect(field()).toBeNull();

        await view.get('[data-slot="shell-phone-search"]').trigger("click");
        await flushPromises();
        await nextTick();

        expect(dialog()).not.toBeNull();
        expect(document.activeElement).toBe(field());
    });
});

describe("the user menu (ADR-0169)", () => {
    const ada = { name: "Ada Lovelace", items: [{ label: "Profile", url: "/profile" }], signOutUrl: "/logout" };

    // reka's trigger does not open on a synthetic pointerdown under happy-dom, so the menu's own
    // open model is set as the trigger sets it; the browser proof is owed.
    async function openMenu(): Promise<void> {
        await wrapper!.findComponent(DropdownMenu).vm.$emit("update:open", true);
        await flushPromises();
    }


    it("is drawn only for a signed in reader, named by the user and showing initials, beside the theme button", () => {
        shell({ appearance: "light" });
        expect(wrapper!.find('[data-slot="shell-user-menu-trigger"]').exists()).toBe(false);
        wrapper!.unmount();

        shell({ appearance: "light", user: ada });
        expect(wrapper!.get('[data-slot="shell-user-menu-trigger"]').attributes("aria-label")).toBe("User menu: Ada Lovelace");
        expect(wrapper!.get('[data-slot="shell-user-initials"]').text()).toBe("AL");
        expect(wrapper!.find('[data-slot="shell-theme-switcher"]').exists()).toBe(true);
    });

    it("holds the application's items and sign out, which posts, and no theme rows", async () => {
        shell({ appearance: "dark", user: ada });
        await openMenu();

        const menu = document.querySelector('[data-slot="shell-user-menu"]')!;

        expect(menu.querySelector('a[href="/profile"]')?.textContent?.trim()).toBe("Profile");
        expect(menu.querySelector('[data-slot="shell-sign-out"]')).not.toBeNull();
        expect(menu.querySelectorAll('[role="menuitemradio"]')).toHaveLength(0);

        (document.querySelector('[data-slot="shell-sign-out"]') as HTMLElement).click();
        await flushPromises();
        expect(hoisted.post).toHaveBeenCalledWith("/logout");
    });

    it("draws no sign out without a url", async () => {
        shell({ user: { name: "Ada", items: [{ label: "Profile", url: "/profile" }] } });
        await openMenu();

        expect(document.querySelector('[data-slot="shell-user-menu"]')).not.toBeNull();
        expect(document.querySelector('[data-slot="shell-sign-out"]')).toBeNull();
    });

    it("draws the avatar alone, named by the user, when the menu would hold nothing but the name", () => {
        shell({ user: { name: "Ada Lovelace" } });

        expect(wrapper!.find('[data-slot="shell-user-menu-trigger"]').exists()).toBe(false);
        expect(wrapper!.get('[data-slot="shell-user-avatar"]').attributes()).toMatchObject({ role: "img", "aria-label": "Ada Lovelace" });
        expect(wrapper!.get('[data-slot="shell-user-initials"]').text()).toBe("AL");
    });
});

describe("the database notifications panel (ADR-0169)", () => {
    const urls = {
        markAllAsRead: "/oriel/notifications/mark-all-as-read",
        clear: "/oriel/notifications",
        close: "/oriel/notifications/{id}",
        markAsRead: "/oriel/notifications/{id}/mark-as-read",
        markAsUnread: "/oriel/notifications/{id}/mark-as-unread",
        post: "/oriel/notifications/{id}/actions/{action}",
    };
    const stored = (notifications: unknown[], unread: number, polling?: string) => ({ orielNavigation: navigation, orielDatabaseNotifications: { unread, notifications, urls, ...(polling === undefined ? {} : { polling }) } });

    beforeEach(() => {
        hoisted.post.mockClear();
        hoisted.delete.mockClear();
        hoisted.reload.mockClear();
        hoisted.visit.mockClear();
    });

    async function openPanel(): Promise<Element> {
        await wrapper!.get('[data-slot="shell-notifications-trigger"]').trigger("click");
        await flushPromises();

        return document.querySelector('[data-slot="shell-notifications"]')!;
    }

    it("draws no bell without the shared prop, and a bell naming the unread count with it", () => {
        shell();
        expect(wrapper!.find('[data-slot="shell-notifications-trigger"]').exists()).toBe(false);
        wrapper!.unmount();

        shell({}, {}, stored([{ id: "a", title: "Order created", unread: true, date: "1 minute ago" }], 1));
        expect(wrapper!.get('[data-slot="shell-notifications-trigger"]').attributes("aria-label")).toBe("Notifications, 1");
        expect(wrapper!.get('[data-slot="shell-notifications-badge"]').text()).toBe("1");
    });

    it("lists the notifications, and marks all read, clears and closes one through their urls", async () => {
        shell({}, {}, stored([{ id: "a/1", title: "Order created", body: "OR-1", unread: true, date: "1 minute ago" }, { id: "b", title: "Backup", date: "2 days ago" }], 1));
        const panel = await openPanel();

        expect([...panel.querySelectorAll('[data-slot="shell-notification"]')].map((item) => item.hasAttribute("data-unread"))).toEqual([true, false]);
        // v5's `fi-no-notification-unread-ctn`: a primary bar at the start edge, no background. An inset
        // shadow, as a selected table row draws it, since a pseudo element hides the row's background from axe.
        expect([...panel.querySelectorAll('[data-slot="shell-notification"]')].map((item) => item.classList.contains("inset-shadow-[2px_0_0_0_var(--primary)]") && !item.className.includes("bg-muted"))).toEqual([true, false]);

        (panel.querySelector('[data-slot="shell-notifications-mark-all"]') as HTMLElement).click();
        (panel.querySelector('[data-slot="shell-notifications-clear"]') as HTMLElement).click();
        (panel.querySelector('[aria-label="Close: Order created"]') as HTMLElement).click();

        expect(hoisted.post).toHaveBeenCalledWith(urls.markAllAsRead, {}, expect.objectContaining({ preserveState: true }));
        expect(hoisted.delete.mock.calls.map((call) => call[0])).toEqual([urls.clear, "/oriel/notifications/a%2F1"]);
    });

    it("describes the panel by an element that exists, with notifications and without", async () => {
        for (const notifications of [[{ id: "a", title: "Order created", date: "1 minute ago" }], []]) {
            shell({}, {}, stored(notifications, 0));
            const panel = await openPanel();

            expect(document.getElementById(panel.getAttribute("aria-describedby") ?? "")).not.toBeNull();
            wrapper!.unmount();
        }
    });

    it("draws v5's empty state with no notifications", async () => {
        shell({}, {}, stored([], 0));
        const panel = await openPanel();

        expect(panel.querySelector('[data-slot="shell-notifications-empty"]')?.textContent).toContain("No notifications");
        expect(panel.querySelector('[data-slot="shell-notifications-empty"]')?.textContent).toContain("Please check again later.");
        expect(panel.querySelector('[data-slot="shell-notifications-clear"]')).toBeNull();
    });

    it("draws a stored notification's actions and runs v5's close, markAsRead and markAsUnread through the reader's own routes", async () => {
        const action = (label: string, props: Record<string, unknown>) => ({ type: "action", props: { label, variant: "link", ...props } });
        const open = vi.spyOn(window, "open").mockReturnValue(null);
        shell({}, {}, stored([{
            id: "n1",
            title: "New order",
            unread: true,
            date: "now",
            actions: [
                action("View", { url: "/shop/orders/1", markAsRead: true }),
                action("Hide", { close: true, markAsRead: true }),
                action("Unread", { markAsUnread: true }),
                action("Open", { url: "/shop/orders/1" }),
                action("Tab", { url: "/files/1", urlInNewTab: true, markAsRead: true }),
            ],
        }], 1));
        const panel = await openPanel();
        const button = (label: string) => [...panel.querySelectorAll<HTMLElement>('[data-slot="shell-notification-actions"] button')].find((element) => element.textContent?.trim() === label)!;

        button("View").click();
        expect(hoisted.post).toHaveBeenLastCalledWith("/oriel/notifications/n1/mark-as-read", {}, expect.objectContaining({ preserveState: true }));
        expect(hoisted.visit).not.toHaveBeenCalled();
        (hoisted.post.mock.lastCall![2] as { onFinish: () => void }).onFinish();
        expect(hoisted.visit).toHaveBeenCalledWith("/shop/orders/1");

        // v5's click handler: close wins over markAsRead, and closing deletes the row.
        button("Hide").click();
        expect(hoisted.delete).toHaveBeenLastCalledWith("/oriel/notifications/n1", expect.objectContaining({ preserveState: true }));
        expect(hoisted.post).toHaveBeenCalledTimes(1);

        button("Unread").click();
        expect(hoisted.post).toHaveBeenLastCalledWith("/oriel/notifications/n1/mark-as-unread", {}, expect.anything());

        hoisted.visit.mockClear();
        button("Open").click();
        expect(hoisted.visit).toHaveBeenCalledWith("/shop/orders/1", expect.objectContaining({ onHttpException: expect.any(Function) }));
        expect(hoisted.post).toHaveBeenCalledTimes(2);

        // A new tab opens inside the click, so no blocker eats it, and the write runs beside it.
        button("Tab").click();
        expect(open).toHaveBeenCalledWith("/files/1", "_blank", "noopener");
        expect(hoisted.post).toHaveBeenLastCalledWith("/oriel/notifications/n1/mark-as-read", {}, expect.not.objectContaining({ onFinish: expect.anything() }));
        open.mockRestore();
    });

    it("closes the panel when a stored action leaves for a same tab url, as v5's page change does, and keeps it for a new tab", async () => {
        const action = (label: string, props: Record<string, unknown>) => ({ type: "action", props: { label, variant: "link", ...props } });
        const open = vi.spyOn(window, "open").mockReturnValue(null);

        for (const [props, closes] of [[{ url: "/shop/orders/1", markAsRead: true }, true], [{ url: "/shop/orders/1" }, true], [{ url: "/files/1", urlInNewTab: true }, false], [{ markAsUnread: true }, false]] as const) {
            shell({}, {}, stored([{ id: "n1", title: "New order", unread: true, date: "now", actions: [action("Go", props)] }], 1));
            const panel = await openPanel();
            panel.querySelector<HTMLElement>('[data-slot="shell-notification-actions"] button')!.click();
            await flushPromises();

            expect(document.querySelector('[data-slot="shell-notifications"]') === null, JSON.stringify(props)).toBe(closes);
            wrapper!.unmount();
        }

        open.mockRestore();
    });

    it("fires a stored action's browser event on window with its data, beside its write, and keeps the panel open", async () => {
        const action = (label: string, props: Record<string, unknown>) => ({ type: "action", props: { label, variant: "link", ...props } });
        const heard: unknown[] = [];
        const listener = (event: Event) => heard.push((event as CustomEvent).detail);
        window.addEventListener("export-shown", listener);
        shell({}, {}, stored([{ id: "n1", title: "Export", unread: true, date: "now", actions: [action("Show", { event: "export-shown", eventData: { id: 7 }, markAsRead: true }), action("Ping", { event: "export-shown" })] }], 1));
        const panel = await openPanel();
        const button = (label: string) => [...panel.querySelectorAll<HTMLElement>('[data-slot="shell-notification-actions"] button')].find((element) => element.textContent?.trim() === label)!;

        button("Show").click();
        button("Ping").click();
        await flushPromises();
        window.removeEventListener("export-shown", listener);

        expect(heard).toEqual([{ id: 7 }, {}]);
        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(hoisted.post).toHaveBeenLastCalledWith("/oriel/notifications/n1/mark-as-read", {}, expect.objectContaining({ preserveState: true }));
        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(document.querySelector('[data-slot="shell-notifications"]')).not.toBeNull();
    });

    it("posts a stored postToUrl action through the reader's own row by its index, never to the url it carries, and closes the panel", async () => {
        const action = (label: string, props: Record<string, unknown>) => ({ type: "action", props: { label, variant: "link", ...props } });
        shell({}, {}, stored([{ id: "a/1", title: "Export failed", unread: true, date: "now", actions: [action("View", { url: "/exports/7" }), action("Retry", { url: "/exports/7/retry", postToUrl: true, markAsRead: true })] }], 1));
        const panel = await openPanel();
        const retry = [...panel.querySelectorAll<HTMLElement>('[data-slot="shell-notification-actions"] button')].find((element) => element.textContent?.trim() === "Retry")!;

        retry.click();
        await flushPromises();

        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(hoisted.post).toHaveBeenLastCalledWith("/oriel/notifications/a%2F1/actions/1", {}, expect.objectContaining({ preserveScroll: true }));
        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(document.querySelector('[data-slot="shell-notifications"]')).toBeNull();
    });

    // A background read like every other renderer poll (core ADR-0163): it keeps a form's errors,
    // which Laravel's always-shared empty bag would wipe, and the server keeps it off the session.
    it("polls the shared prop alone at the server's interval, as a background read that keeps the errors on screen", async () => {
        vi.useFakeTimers();

        try {
            shell({}, {}, stored([], 0, "30s"));
            vi.advanceTimersByTime(30_000);

            expect(hoisted.reload).toHaveBeenCalledTimes(1);
            expect(hoisted.reload.mock.calls[0]![0]).toMatchObject({ only: ["orielDatabaseNotifications"], preserveErrors: true, preserveUrl: true, headers: { "X-Oriel-Background": "1" } });
        } finally {
            vi.useRealTimers();
        }
    });

    it("stops polling in a hidden tab and backs off when the server fails", async () => {
        vi.useFakeTimers();
        const visibility = vi.spyOn(document, "visibilityState", "get");

        try {
            shell({}, {}, stored([], 0, "30s"));

            visibility.mockReturnValue("hidden");
            vi.advanceTimersByTime(60_000);
            expect(hoisted.reload).not.toHaveBeenCalled();

            visibility.mockReturnValue("visible");
            vi.advanceTimersByTime(30_000);
            expect(hoisted.reload).toHaveBeenCalledTimes(1);
            const tick = hoisted.reload.mock.calls[0]![0] as { onHttpException: (response: unknown) => unknown; onFinish: () => void };
            expect(tick.onHttpException({ status: 500 })).toBe(false);
            tick.onFinish();

            vi.advanceTimersByTime(30_000);
            expect(hoisted.reload).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(30_000);
            expect(hoisted.reload).toHaveBeenCalledTimes(2);
        } finally {
            visibility.mockRestore();
            vi.useRealTimers();
        }
    });
});

// Core ADR-0008 amendment 2026-12-01: a javascript:, data: or vbscript: url from the wire is drawn as no url.
describe("script urls in the shell", () => {
    beforeEach(() => {
        hoisted.post.mockClear();
        hoisted.visit.mockClear();
    });

    it("draws a navigation item, the brand and a breadcrumb with a script url as text with no href, beside a real link", () => {
        const view = shell(
            { brandName: "Acme", homeUrl: " JavaScript:alert(1)" },
            {},
            { orielNavigation: { groups: [{ items: [{ label: "Bad", url: "java\tscript:alert(1)" }, { label: "Good", url: "/good" }] }] }, orielBreadcrumbs: [{ label: "Bad crumb", url: "data:text/html,x" }, { label: "Good crumb", url: "/good" }, { label: "Here" }] },
        );

        expect(view.get('[data-slot="shell-brand"]').attributes("href")).toBeUndefined();
        expect(view.findAll('[data-slot="shell-item"]').map((item) => [item.findAll("span").at(-1)!.text(), item.attributes("href")])).toEqual([["Bad", undefined], ["Good", "/good"]]);
        expect(view.findAll('nav[aria-label="Breadcrumb"] a').map((link) => link.attributes("href"))).toEqual(["/good"]);
        expect(view.get('nav[aria-label="Breadcrumb"]').text()).toContain("Bad crumb");
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('navigation item "Bad"'));
        consoleSpies.warn.mockClear();
    });

    it("draws a user menu item with a script url with no href", async () => {
        shell({ user: { name: "Ada", items: [{ label: "Evil", url: "vbscript:x" }, { label: "Profile", url: "/profile" }] } });
        await wrapper!.findComponent(DropdownMenu).vm.$emit("update:open", true);
        await flushPromises();

        const items = [...document.querySelectorAll('[data-slot="shell-user-menu-item"]')];

        expect(items.map((item) => [item.textContent?.trim(), item.getAttribute("href")])).toEqual([["Evil", null], ["Profile", "/profile"]]);
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('user menu item "Evil"'));
        consoleSpies.warn.mockClear();
    });

    it("runs a stored notification's write but follows no script url after it", async () => {
        const urls = { markAllAsRead: "/m", clear: "/c", close: "/n/{id}", markAsRead: "/n/{id}/read", markAsUnread: "/n/{id}/unread", post: "/n/{id}/{action}" };
        shell({}, {}, { orielNavigation: navigation, orielDatabaseNotifications: { unread: 1, urls, notifications: [{ id: "n1", title: "T", unread: true, date: "now", actions: [{ type: "action", props: { label: "View", url: "javascript:alert(1)", markAsRead: true } }] }] } });
        await wrapper!.get('[data-slot="shell-notifications-trigger"]').trigger("click");
        await flushPromises();

        (document.querySelector('[data-slot="shell-notification-actions"] button') as HTMLElement).click();

        expect(hoisted.post).toHaveBeenLastCalledWith("/n/n1/read", {}, expect.not.objectContaining({ onFinish: expect.anything() }));
        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(document.querySelector('[data-slot="shell-notifications"]')).not.toBeNull();
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('notification action "View"'));
        consoleSpies.warn.mockClear();
    });
});

describe("OrielShell content width", () => {
    const limit = (view: VueWrapper) => view.get('[data-slot="shell-content-limit"]');

    it("limits the main area to 7xl by default, centred, inside the content and under a header that stays full width", () => {
        const view = shell({}, { default: '<p data-test="content">Page</p>' });

        expect(limit(view).classes()).toEqual(expect.arrayContaining(["mx-auto", "w-full", "max-w-7xl"]));
        expect(view.get('[data-slot="shell-content"]').element.firstElementChild).toBe(limit(view).element);
        expect(limit(view).find('[data-test="content"]').exists()).toBe(true);
        expect(view.get('[data-slot="shell-header"]').classes().join(" ")).not.toContain("max-w");
    });

    it("takes the shell's prop, and the page's own prop over it", () => {
        expect(limit(shell({ maxContentWidth: "3xl" })).classes()).toContain("max-w-3xl");
        expect(limit(shell({ maxContentWidth: "3xl" }, {}, { maxContentWidth: "5xl" })).classes()).toContain("max-w-5xl");
        expect(limit(shell({ maxContentWidth: "3xl" }, {}, { maxContentWidth: "5xl" })).classes()).not.toContain("max-w-3xl");
    });

    it("draws no limit for full", () => {
        const classes = limit(shell({ maxContentWidth: "full" })).classes();

        expect(classes).toContain("max-w-full");
        expect(classes).not.toContain("max-w-7xl");
        expect(limit(shell({}, {}, { maxContentWidth: "full" })).classes()).toContain("max-w-full");
    });

    it("treats a token outside the vocabulary as the class string, as the simple page does", () => {
        expect(limit(shell({ maxContentWidth: "max-w-[40rem]" })).classes()).toContain("max-w-[40rem]");
    });
});

describe("top navigation", () => {
    const withTop = (props: Record<string, unknown> = {}, slots: Record<string, string> = {}, pageProps?: Record<string, unknown>) =>
        shell({ topNavigation: true, brandName: "Acme", ...props }, slots, pageProps);
    const bar = () => document.querySelector('[data-slot="shell-topbar"]')!;
    const groupTrigger = () => document.querySelector<HTMLElement>('[data-slot="shell-topbar-group"]')!;

    async function openGroup(): Promise<Element> {
        groupTrigger().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
        await flushPromises();

        return document.querySelector('[data-slot="shell-topbar-menu"]')!;
    }

    it("draws no sidebar on a desktop, and a header with the brand and the main navigation in it", () => {
        withTop();

        expect(document.querySelector('[data-slot="sidebar"]')).toBeNull();
        expect(document.querySelector('[data-slot="sidebar-trigger"]')).toBeNull();
        expect(bar().tagName).toBe("HEADER");
        expect(bar().closest("main")).toBeNull();
        expect(bar().querySelector('[data-slot="shell-brand"]')?.textContent).toContain("Acme");
        expect(bar().querySelector('nav[aria-label="Main"]')).not.toBeNull();
    });

    it("draws an ungrouped item as a link and a labelled group as a menu button holding its items", async () => {
        withTop();
        const nav = bar().querySelector("nav")!;

        expect([...nav.querySelectorAll("a")].map((link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([["Nv Dashboard", "/nv-dashboard"]]);
        expect(groupTrigger().tagName).toBe("BUTTON");
        expect(groupTrigger().textContent?.trim()).toBe("Work");
        expect(groupTrigger().getAttribute("aria-haspopup")).toBe("menu");
        expect(document.querySelector('[data-slot="shell-topbar-menu"]')).toBeNull();

        const menu = await openGroup();

        expect([...menu.querySelectorAll('[role="menuitem"]')].map((item) => [item.getAttribute("aria-label") ?? item.textContent?.trim(), item.getAttribute("href")])).toEqual([
            ["Nv Projects, 12", "/nv-projects"],
            ["Nv Clients, 3", "/nv-clients"],
            ["Nv Archive", "/nv-archive"],
        ]);
    });

    it("draws the icons, the badge colours and the badge tooltip the sidebar draws", async () => {
        withTop({}, {}, {
            orielNavigation: { groups: [{ items: [{ label: "Nv Inbox", url: "/nv-inbox", icon: "layout-dashboard", badge: { value: "7", color: "danger", tooltip: "Unread mail" } }] }, ...navigation.groups.slice(1)] },
        });
        const link = bar().querySelector<HTMLElement>('a[href="/nv-inbox"]')!;

        expect(link.querySelector('[data-icon="layout-dashboard"]')).not.toBeNull();
        expect(link.getAttribute("aria-label")).toBe("Nv Inbox, 7");
        expect(document.getElementById(link.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Unread mail");
        expect(link.querySelector('[data-slot="shell-item-badge"]')?.className).toContain("bg-destructive/10");

        const menu = await openGroup();

        expect(menu.querySelector('[data-icon="folder-kanban"]')).not.toBeNull();
        expect(menu.querySelector('[aria-label="Nv Clients, 3"] [data-slot="shell-item-badge"]')?.className).toContain("bg-warning/10");
        expect(menu.querySelector('[aria-label="Nv Projects, 12"] [data-slot="shell-item-badge"]')?.className).not.toContain("bg-warning/10");
    });

    it("marks the current item, and the group that holds it, beside items that are not", async () => {
        withTop();
        expect(groupTrigger().getAttribute("data-active")).toBe("true");
        expect(bar().querySelector('a[href="/nv-dashboard"]')?.getAttribute("aria-current")).toBeNull();

        const menu = await openGroup();

        expect([...menu.querySelectorAll('[role="menuitem"]')].map((item) => item.getAttribute("aria-current"))).toEqual(["page", null, null]);
        wrapper!.unmount();

        withTop({}, {}, { orielNavigation: navigation });
        hoisted.page.url = "/nv-dashboard";
        await nextTick();
        expect(bar().querySelector('a[href="/nv-dashboard"]')?.getAttribute("aria-current")).toBe("page");
        expect(groupTrigger().getAttribute("data-active")).toBeNull();
    });

    it("keeps the search field, the bell, the theme button and the user menu in the bar, and the trail above the page", () => {
        withTop(
            { searchUrl: "/search", appearance: "light", user: { name: "Ada Lovelace", signOutUrl: "/logout" } },
            {},
            { orielNavigation: navigation, orielBreadcrumbs: trail, orielDatabaseNotifications: { unread: 0, notifications: [], urls: { markAllAsRead: "/m", clear: "/c", close: "/n/{id}", markAsRead: "/r/{id}", markAsUnread: "/u/{id}", post: "/p/{id}/{action}" } } },
        );

        expect(bar().querySelector('[data-slot="global-search-input"]')).not.toBeNull();
        expect(bar().querySelector('[data-slot="shell-notifications-trigger"]')).not.toBeNull();
        expect(bar().querySelector('[data-slot="shell-theme-switcher"]')).not.toBeNull();
        expect(bar().querySelector('[data-slot="shell-user-menu-trigger"]')).not.toBeNull();
        expect(bar().querySelector('nav[aria-label="Breadcrumb"]')).toBeNull();
        expect(document.querySelector('main nav[aria-label="Breadcrumb"]')?.textContent).toContain("Apollo");
    });

    it("draws the user slot as the rail draws it, and the header slot in place of the whole bar's content", () => {
        withTop({}, { user: "<i data-test=\"slot-user\">Guest</i>" });
        expect(bar().querySelector('[data-test="slot-user"]')).not.toBeNull();
        wrapper!.unmount();

        withTop({}, { header: "<b data-test=\"slot-header\">Own</b>" });
        expect(bar().querySelector('[data-test="slot-header"]')).not.toBeNull();
        expect(bar().querySelector("nav")).toBeNull();
    });

    it("keeps the sidebar sheet on a phone, with the trigger and the navigation in it, and no bar navigation", async () => {
        vi.stubGlobal("matchMedia", (query: string) => ({
            matches: query.includes("max-width: 767px"),
            media: query,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            addListener: () => undefined,
            removeListener: () => undefined,
        }));

        try {
            withTop();
            expect(bar().querySelector('nav[aria-label="Main"]')).toBeNull();

            await wrapper!.get('[data-slot="sidebar-trigger"]').trigger("click");
            await flushPromises();

            expect(document.querySelector('[role="dialog"] nav[aria-label="Main"] a[href="/nv-projects"]')).not.toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("leaves the sidebar alone when the prop is absent", () => {
        shell();
        expect(document.querySelector('[data-slot="shell-topbar"]')).toBeNull();
        expect(document.querySelector('[data-slot="sidebar"]')).not.toBeNull();
    });
});

describe("right to left", () => {
    beforeEach(() => {
        document.documentElement.dir = "rtl";
    });

    afterEach(() => {
        document.documentElement.removeAttribute("dir");
    });

    const side = () => document.querySelector('[data-slot="sidebar"]')?.getAttribute("data-side");

    it("draws the desktop sidebar from the inline start in both directions, with no remount", async () => {
        shell();
        expect(side()).toBe("left");

        document.documentElement.dir = "ltr";
        await flushPromises();
        expect(side()).toBe("left");
    });

    it("opens the phone sheet and the notifications panel from the inline start and end", async () => {
        vi.stubGlobal("matchMedia", (query: string) => ({
            matches: query.includes("max-width: 767px"),
            media: query,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            addListener: () => undefined,
            removeListener: () => undefined,
        }));

        try {
            shell();
            await wrapper!.get('[data-slot="sidebar-trigger"]').trigger("click");
            await flushPromises();
            expect(document.querySelector('[data-slot="sidebar"][data-mobile="true"]')?.getAttribute("data-side")).toBe("right");
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("opens the notifications panel on the left, as v5 does", async () => {
        const urls = { markAllAsRead: "/m", clear: "/c", close: "/n/{id}", markAsRead: "/r/{id}", markAsUnread: "/u/{id}", post: "/p/{id}/{action}" };
        shell({}, {}, { orielNavigation: navigation, orielDatabaseNotifications: { unread: 0, notifications: [], urls } });
        await wrapper!.get('[data-slot="shell-notifications-trigger"]').trigger("click");
        await flushPromises();

        expect(document.querySelector('[data-slot="shell-notifications"]')?.getAttribute("data-side")).toBe("left");
    });

    it("leaves the vendored parts to their own logical classes", () => {
        shell();

        expect(document.querySelector('[data-slot="sidebar-inset"]')?.className).toContain("md:peer-data-[variant=inset]:ms-0");
        expect(document.querySelector('[data-slot="shell-item-badge"]')?.className).toContain("end-1");
        expect(document.querySelector('[data-slot="shell-item-badge"]')?.className).not.toContain("left-1");
        expect(document.querySelector('[data-slot="sidebar-trigger"] svg')?.classList.contains("rtl:rotate-180")).toBe(true);
    });

    it("gives reka's menus the page's direction, so they align from the inline start", async () => {
        shell({ topNavigation: true });
        document.querySelector('[data-slot="shell-topbar-group"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
        await flushPromises();

        expect(document.querySelector('[data-slot="shell-topbar-menu"]')?.closest("[data-reka-popper-content-wrapper]")?.getAttribute("dir")).toBe("rtl");
    });

    it("leaves a left to right page on the left", () => {
        document.documentElement.removeAttribute("dir");
        shell();

        expect(side()).toBe("left");
    });
});

describe("OrielShell live notifications", () => {
    const channelProps = { orielNavigation: navigation, orielBroadcast: { channel: "App.Models.User.1" } };
    const echoOf = (listening: string[]) => ({
        private: (name: string) => ({
            listen: (event: string) => (listening.push(`${name} ${event}`), undefined),
            stopListening: (event: string) => (listening.push(`stop ${name} ${event}`), undefined),
        }),
    });

    afterEach(() => {
        delete (window as { Echo?: unknown }).Echo;
    });

    it("subscribes to the shared channel with the echo prop, and unsubscribes on unmount", () => {
        const log: string[] = [];
        shell({ echo: echoOf(log) }, {}, channelProps);

        expect(log).toEqual(["App.Models.User.1 .Illuminate\\Notifications\\Events\\BroadcastNotificationCreated", "App.Models.User.1 .database-notifications.sent"]);

        wrapper!.unmount();

        expect(log.filter((line) => line.startsWith("stop "))).toHaveLength(2);
    });

    it("prefers the echo prop to window.Echo, and falls back to it", () => {
        const own: string[] = [];
        const ambient: string[] = [];
        (window as { Echo?: unknown }).Echo = echoOf(ambient);
        shell({ echo: echoOf(own) }, {}, channelProps);
        wrapper!.unmount();
        shell({}, {}, channelProps);

        expect(own).toHaveLength(4);
        expect(ambient.filter((line) => !line.startsWith("stop "))).toHaveLength(2);
    });

    it("draws the shell as before with no Echo and no channel", () => {
        const log: string[] = [];

        expect(() => shell({ echo: echoOf(log) })).not.toThrow();
        expect(log).toEqual([]);
        expect(() => shell({}, {}, channelProps)).not.toThrow();
    });
});
