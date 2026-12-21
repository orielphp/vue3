import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import OrielSubNavigation from "@/components/OrielSubNavigation.vue";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return {
        ...actual,
        Link: defineComponent({
            props: { href: String },
            setup:
                (props, { slots, attrs }) =>
                () =>
                    h("a", { ...attrs, href: props.href }, slots.default?.()),
        }),
    };
});

/** ADR-0181 slice 4: groups and badges inside a sub navigation, and v5's phone dropdown. */
const items = [
    { label: "Home", url: "/home" },
    {
        label: "Profile",
        url: "/profile",
        group: "Account",
        active: true,
        badge: { value: "2", color: "danger", tooltip: "Two tasks" },
    },
    { label: "Security", url: "/security", group: "Account" },
    { label: "Members", url: "/members", group: "Team" },
];
const mounted: ReturnType<typeof mount>[] = [];

function draw(props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
    const wrapper = mount(OrielSubNavigation, {
        props: { items, label: "Settings", ...props },
        slots: Object.fromEntries(Object.entries(slots).map(([name, text]) => [name, () => h("span", text)])),
        attachTo: document.body,
    });
    mounted.push(wrapper);

    return wrapper;
}

afterEach(() => mounted.splice(0).forEach((wrapper) => wrapper.unmount()));

describe("groups and badges", () => {
    it("draws the ungrouped items bare and each group under its label, in a named list", () => {
        const nav = draw().find('[data-slot="sub-navigation-nav"]');
        const headings = nav.findAll('[data-slot="sub-navigation-group-label"]');

        expect(headings.map((node) => node.text())).toEqual(["Account", "Team"]);
        expect(nav.findAll('[data-slot="sub-navigation-item"]').map((node) => node.text().replace(/\s+/g, " "))).toEqual(["Home", "Profile2", "Security", "Members"]);

        const account = nav.findAll("ul[aria-labelledby]")[0]!;

        expect(account.attributes("aria-labelledby")).toBe(headings[0]!.attributes("id"));
        expect(account.findAll("a").map((node) => node.text().replace(/\s+/g, " "))).toEqual(["Profile2", "Security"]);
    });

    it("draws a group's badge inside its link, and names the link with it", () => {
        const link = draw().find('a[href="/profile"]');

        expect(link.find('[data-slot="shell-item-badge"]').text()).toBe("2");
        expect(link.attributes("aria-label")).toBe("Profile, 2");
    });

    it("draws no group label for a list that declares no group", () => {
        const wrapper = draw({
            items: [
                { label: "Home", url: "/home" },
                { label: "Edit", url: "/edit" },
            ],
        });

        expect(wrapper.find('[data-slot="sub-navigation-group-label"]').exists()).toBe(false);
        expect(wrapper.findAll("ul")).toHaveLength(1);
    });
});

describe("the phone dropdown", () => {
    const phone = () => document.querySelector<HTMLElement>('[data-slot="sub-navigation-mobile-trigger"]')!;

    async function open(): Promise<void> {
        phone().dispatchEvent(
            new KeyboardEvent("keydown", {
                key: "ArrowDown",
                bubbles: true,
                cancelable: true,
            }),
        );
        await flushPromises();
    }

    it("shows from the phone up to md, a button named for the active item, for every position", () => {
        for (const position of ["start", "end", "top"]) {
            draw({ position });
            const trigger = phone();

            expect(trigger.textContent).toContain("Profile");
            expect(trigger.closest('[data-region="mobile"]')?.classList.contains("md:hidden")).toBe(true);
            mounted.splice(0).forEach((wrapper) => wrapper.unmount());
        }
    });

    it("names the button for the list's label while no item is active", () => {
        draw({ items: items.map(({ active: _active, ...item }) => item) });

        expect(phone().textContent).toContain("Settings");
    });

    it("draws a group label on the top tab strip in the strip's own contrast, and muted elsewhere", () => {
        const label = (position: string) => draw({ position }).find('[data-slot="sub-navigation-group-label"]').classes();

        expect(label("top")).toContain("text-foreground/60");
        expect(label("top")).not.toContain("text-muted-foreground");
        expect(label("start")).toContain("text-muted-foreground");
    });

    it("hides the desktop list below md and lays the start, end and top out from md", () => {
        const start = draw();

        expect(start.find('[data-slot="sub-navigation-aside"]').classes()).toEqual(expect.arrayContaining(["hidden", "md:flex", "md:w-56"]));
        expect(start.find('[data-slot="sub-navigation"]').classes()).toContain("md:flex-row");
        expect(draw({ position: "end" }).find('[data-slot="sub-navigation-aside"]').classes()).toContain("md:order-last");
        expect(draw({ position: "top" }).find('[data-slot="sub-navigation"]').classes()).not.toContain("md:flex-row");
    });

    it("lists every item as a link with the groups as menu headers, the active one marked, badges inside", async () => {
        draw();
        await open();
        const menu = document.querySelector('[data-slot="dropdown-menu-content"]')!;

        expect([...menu.querySelectorAll('[data-slot="dropdown-menu-label"]')].map((node) => node.textContent)).toEqual(["Account", "Team"]);
        expect([...menu.querySelectorAll("a")].map((node) => node.getAttribute("href"))).toEqual(["/home", "/profile", "/security", "/members"]);
        expect(menu.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/profile");
        expect(menu.querySelector('a[href="/profile"] [data-slot="shell-item-badge"]')?.textContent).toBe("2");
        expect(menu.querySelector('a[href="/security"] [data-slot="shell-item-badge"]')).toBeNull();
    });

    it("takes each entry's own badge, icon and url, not its group's first item", async () => {
        draw({
            items: [
                { label: "A", url: "/a", icon: "x", badge: { value: "9" } },
                { label: "B", url: "/b", group: "G" },
            ],
        });
        await open();

        expect(document.querySelector('[data-slot="dropdown-menu-content"] a[href="/b"] [data-slot="shell-item-badge"]')).toBeNull();
    });

    it("keeps the two mobile hook slots around the button, and leaves the rest of the hooks in the aside", () => {
        const wrapper = draw(
            {},
            {
                "mobile-before": "before",
                "mobile-after": "after",
                before: "b",
                "sidebar-before": "sb",
                after: "a",
                "sidebar-after": "sa",
            },
        );
        const region = wrapper.find('[data-region="mobile"]');

        expect([...region.element.children].map((node) => node.getAttribute("data-region") ?? node.getAttribute("data-slot"))).toEqual([
            "mobile-before",
            "sub-navigation-mobile-trigger",
            "mobile-after",
        ]);
        expect(
            ["before", "sidebar-before", "after", "sidebar-after"].map((name) => wrapper.find('[data-slot="sub-navigation-aside"]').find(`[data-region="${name}"]`).exists()),
        ).toEqual([true, true, true, true]);
    });
});
