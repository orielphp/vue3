import { nextTick } from "vue";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { columnOrderClasses, columnStartClasses, flexClasses, flexItemClasses } from "@/lib/gridClasses";
import { consoleSpies } from "./console-guard";

const spies = consoleSpies;

const textNode = (content: string): OrielNode => ({ type: "text", props: { content } });

const tabsNode = (overrides: Partial<OrielNode> = {}): OrielNode => ({
    type: "tabs",
    props: { label: "Settings", translations: { hasErrors: "Contains errors" } },
    children: [
        { type: "tab", key: "one", props: { label: "One" }, children: [textNode("first panel")] },
        { type: "tab", key: "two", props: { label: "Two" }, children: [textNode("second panel")] },
    ],
    ...overrides,
});

/*
 * The order and start class tables, the flex tables, Tabs and Flex, and the section's collapse
 * persistence.
 */

describe("columnOrderClasses", () => {
    it("maps a bare value to the lg row alone, with no implicit base", () => {
        expect(columnOrderClasses(3)).toEqual(["lg:order-3"]);
        expect(columnOrderClasses("first")).toEqual(["lg:order-first"]);
        expect(columnOrderClasses(-2)).toEqual(["lg:-order-2"]);
    });

    it("maps a breakpoint object in wire order", () => {
        expect(columnOrderClasses({ default: 1, md: 3, "2xl": "last" })).toEqual([
            "order-1",
            "md:order-3",
            "2xl:order-last",
        ]);
    });

    it("emits nothing for an absent value", () => {
        expect(columnOrderClasses(undefined)).toEqual([]);
        expect(columnOrderClasses(null)).toEqual([]);
    });

    it("warns and ignores an out-of-vocabulary value under the tolerant runtime", () => {
        expect(columnOrderClasses(99)).toEqual([]);
        expect(columnOrderClasses({ xs: 2 })).toEqual([]);
        expect(columnOrderClasses("auto")).toEqual([]);
        expect(spies.warn).toHaveBeenCalled();
        spies.warn.mockClear();
    });

    it("keeps the valid entries of a partly invalid object", () => {
        expect(columnOrderClasses({ md: 2, xl: 44 })).toEqual(["md:order-2"]);
        expect(spies.warn).toHaveBeenCalled();
        spies.warn.mockClear();
    });
});

describe("columnStartClasses", () => {
    it("maps the numeric, negative, and auto forms across breakpoints", () => {
        expect(columnStartClasses(7)).toEqual(["lg:col-start-7"]);
        expect(columnStartClasses({ sm: -4, md: "auto" })).toEqual(["sm:-col-start-4", "md:col-start-auto"]);
    });

    it("warns and ignores an order keyword, which is not a start value", () => {
        expect(columnStartClasses("first")).toEqual([]);
        expect(spies.warn).toHaveBeenCalled();
        spies.warn.mockClear();
    });
});

describe("flexClasses", () => {
    it("is a horizontal row with start alignment by default", () => {
        expect(flexClasses(undefined, undefined, undefined)).toEqual([
            "flex",
            "gap-4",
            "flex-row",
            "justify-start",
            "items-start",
        ]);
    });

    it("stacks below the from breakpoint and applies both alignments", () => {
        expect(flexClasses("md", "between", "center")).toEqual([
            "flex",
            "gap-4",
            "flex-col md:flex-row",
            "justify-between",
            "items-center",
        ]);
    });

    it("wraps an actions row, as v5's .fi-ac row does, and only when asked", () => {
        expect(flexClasses(undefined, undefined, undefined, false, true)).toContain("flex-wrap");
        expect(flexClasses(undefined, undefined, undefined, false, undefined)).not.toContain("flex-wrap");
    });

    it("warns and falls back for an out-of-vocabulary breakpoint or alignment", () => {
        expect(flexClasses("xs", "space-around", "baseline")).toEqual([
            "flex",
            "gap-4",
            "flex-row",
            "justify-start",
            "items-start",
        ]);
        expect(spies.warn).toHaveBeenCalled();
        spies.warn.mockClear();
    });
});

describe("flexItemClasses", () => {
    it("grows by default and carries a child's order", () => {
        expect(flexItemClasses(undefined, undefined)).toEqual(["w-full", "flex-1"]);
        expect(flexItemClasses(undefined, 2)).toEqual(["w-full", "flex-1", "lg:order-2"]);
    });

    it("drops the growth classes when the child opted out", () => {
        expect(flexItemClasses(false, undefined)).toEqual([]);
    });
});

describe("OrielFlex", () => {
    it("renders a row wrapping each child, with growth per child", () => {
        const node: OrielNode = {
            type: "flex",
            props: { from: "md" },
            children: [textNode("left"), { type: "text", props: { content: "right", grow: false } }],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const row = wrapper.find(".flex");

        expect(row.classes()).toEqual(expect.arrayContaining(["flex-col", "md:flex-row", "justify-start", "items-start"]));

        const items = row.element.children;
        expect(items).toHaveLength(2);
        expect(items[0]?.className.split(" ")).toEqual(["w-full", "flex-1"]);
        expect(items[1]?.className).toBe("");
        expect(wrapper.text()).toContain("left");
        expect(wrapper.text()).toContain("right");
    });

    it("draws a row core sends with wrap as a wrapping row", () => {
        const node: OrielNode = { type: "flex", props: { wrap: true }, children: [{ type: "text", props: { content: "a", grow: false } }] };

        expect(mount(OrielNodeRenderer, { props: { node } }).find("[data-slot=flex]").classes()).toContain("flex-wrap");
        expect(mount(OrielNodeRenderer, { props: { node: { ...node, props: {} } } }).find("[data-slot=flex]").classes()).not.toContain("flex-wrap");
    });

    it("ignores columnSpan on a flex child, which is not a grid item", () => {
        const node: OrielNode = {
            type: "flex",
            children: [{ type: "text", props: { content: "left", columnSpan: 6 } }],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.html()).not.toContain("col-span");
    });
});

describe("OrielTabs", () => {
    it("renders a named tablist with one trigger and one panel per tab", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: tabsNode() } });

        const list = wrapper.find('[role="tablist"]');
        expect(list.attributes("aria-label")).toBe("Settings");
        expect(wrapper.findAll('[role="tab"]')).toHaveLength(2);
        expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(2);
        expect(wrapper.findAll('[role="tab"]')[0]?.attributes("aria-selected")).toBe("true");
    });

    it("keeps every panel mounted so a hidden field still renders", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: tabsNode() } });

        // unmountOnHide is off: the inactive panel's content is in the DOM, hidden, rather than
        // absent.
        expect(wrapper.text()).toContain("first panel");
        expect(wrapper.text()).toContain("second panel");
    });

    it("renders the contained surface by default, since contained is a wire default of true", () => {
        // Vue coerces an absent Boolean prop to false, which would invert the two
        // wire defaults that are true. Both are asserted from the absent case.
        const wrapper = mount(OrielNodeRenderer, { props: { node: tabsNode() } });

        expect(wrapper.find('[data-slot="tabs"]').classes()).toEqual(expect.arrayContaining(["border", "bg-card"]));
        expect(wrapper.find('[data-slot="tabs-list"]').classes()).toContain("overflow-x-auto");
    });

    it("drops the contained surface and wraps the list when both are turned off", () => {
        const node = tabsNode();
        node.props = { ...node.props, contained: false, scrollable: false };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="tabs"]').classes()).not.toContain("border");
        expect(wrapper.find('[data-slot="tabs-list"]').classes()).toContain("flex-wrap");
    });

    it("opens the tab named by activeTab, as a 1-indexed position", () => {
        const node = tabsNode();
        node.props = { ...node.props, activeTab: 2 };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.findAll('[role="tab"]')[1]?.attributes("aria-selected")).toBe("true");
    });

    it("falls back to the first tab when activeTab names no tab", () => {
        const node = tabsNode();
        node.props = { ...node.props, activeTab: 9 };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.findAll('[role="tab"]')[0]?.attributes("aria-selected")).toBe("true");
    });

    it("carries the vertical orientation onto the widget's ARIA contract", () => {
        const node = tabsNode();
        node.props = { ...node.props, vertical: true };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[role="tablist"]').attributes("aria-orientation")).toBe("vertical");
    });

    it("gives a keyless tab a positional identity rather than an empty one", () => {
        const node: OrielNode = {
            type: "tabs",
            children: [{ type: "tab", props: { label: "Unlabelled" }, children: [textNode("panel")] }],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("[data-oriel-tab-trigger]").attributes("data-oriel-tab-trigger")).toBe("tab-1");
    });

    it("renders a tab badge with its label, and nests a grid inside a panel", () => {
        const node: OrielNode = {
            type: "tabs",
            children: [
                {
                    type: "tab",
                    key: "one",
                    props: { label: "One", badge: { label: "3", color: "warning" } },
                    children: [{ type: "grid", children: [textNode("inner")] }],
                },
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[role="tab"]').text()).toContain("3");
        expect(wrapper.find('[role="tabpanel"] .grid').exists()).toBe(true);
        expect(wrapper.text()).toContain("inner");
    });

    it("draws a tab badge tooltip around the badge and reads it after the badge text", () => {
        const node: OrielNode = {
            type: "tabs",
            children: [{ type: "tab", key: "one", props: { label: "One", badge: { label: "3", tooltip: "Unread" } }, children: [] }],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[role="tab"] [data-slot="tab-badge-tooltip"]').exists()).toBe(true);
        expect(wrapper.find('[role="tab"]').text()).toContain("3 (Unread)");
    });
});

describe("OrielTabs URL persistence", () => {
    const original = window.location.href;

    afterEach(() => {
        window.history.replaceState(null, "", original);
    });

    it("does not touch the URL without the opt-in", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: tabsNode() } });

        await wrapper.findAll('[role="tab"]')[1]?.trigger("mousedown", { button: 0 });
        await nextTick();

        expect(window.location.search).toBe("");
    });

    it("writes the active tab's key to the named parameter", async () => {
        const node = tabsNode();
        node.props = { ...node.props, tabQueryStringKey: "section" };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        await wrapper.findAll('[role="tab"]')[1]?.trigger("mousedown", { button: 0 });
        await nextTick();

        expect(new URL(window.location.href).searchParams.get("section")).toBe("two");
    });

    // Inertia keeps the page object, remembered state and scroll regions in history.state and
    // reads them back on Back.
    it("keeps Inertia's history state when it writes the tab", async () => {
        const inertia = { page: { component: "Edit", url: "/brands/1" }, rememberedState: { draft: "x" } };
        window.history.replaceState(inertia, "", original);
        const node = tabsNode();
        node.props = { ...node.props, tabQueryStringKey: "section" };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        await wrapper.findAll('[role="tab"]')[1]?.trigger("mousedown", { button: 0 });
        await nextTick();

        expect(new URL(window.location.href).searchParams.get("section")).toBe("two");
        expect(window.history.state).toEqual(inertia);
    });

    it("restores the active tab from the parameter on mount", () => {
        window.history.replaceState(null, "", "?tab=two");

        const node = tabsNode();
        node.props = { ...node.props, tabQueryStringKey: "tab" };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.findAll('[role="tab"]')[1]?.attributes("aria-selected")).toBe("true");
    });

    it("ignores a parameter naming no declared tab", () => {
        window.history.replaceState(null, "", "?tab=gone");

        const node = tabsNode();
        node.props = { ...node.props, tabQueryStringKey: "tab", activeTab: 2 };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.findAll('[role="tab"]')[1]?.attributes("aria-selected")).toBe("true");
    });
});

describe("OrielSection regions", () => {
    it("renders the footer and aside named regions", () => {
        const node: OrielNode = {
            type: "section",
            props: { heading: "Member" },
            slots: {
                aside: [textNode("Applies at next sign-in.")],
                footer: [textNode("Last edited by Ada.")],
            },
            children: [textNode("Content")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("[data-oriel-section-aside]").text()).toContain("Applies at next sign-in.");
        expect(wrapper.find("[data-oriel-section-footer]").text()).toContain("Last edited by Ada.");
        expect(wrapper.text()).toContain("Content");
    });

    it("omits both regions when the wire declares neither", () => {
        const node: OrielNode = { type: "section", props: { heading: "Member" }, children: [textNode("Content")] };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("[data-oriel-section-aside]").exists()).toBe(false);
        expect(wrapper.find("[data-oriel-section-footer]").exists()).toBe(false);
    });
});

describe("OrielSection collapse persistence", () => {
    const collapsibleNode = (props: Record<string, unknown> = {}): OrielNode => ({
        type: "section",
        props: { heading: "About this table", collapsible: true, persistCollapsed: true, ...props },
        children: [textNode("Body")],
    });

    const storageKey = () => Object.keys(window.localStorage).find((key) => key.startsWith("oriel:section:"));

    beforeEach(() => {
        window.localStorage.clear();
    });

    afterEach(() => {
        window.localStorage.clear();
    });

    it("stores the collapsed state and restores it on the next mount", async () => {
        const first = mount(OrielNodeRenderer, { props: { node: collapsibleNode() } });

        await first.find("button").trigger("click");
        expect(first.find('[aria-expanded="false"]').exists()).toBe(true);

        const key = storageKey();
        expect(key).toBeDefined();
        expect(window.localStorage.getItem(key as string)).toBe("true");

        const second = mount(OrielNodeRenderer, { props: { node: collapsibleNode() } });
        expect(second.find('[aria-expanded="false"]').exists()).toBe(true);
    });

    it("clears the key when the section returns to its declared state", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: collapsibleNode() } });

        await wrapper.find("button").trigger("click");
        expect(storageKey()).toBeDefined();

        await wrapper.find("button").trigger("click");
        expect(storageKey()).toBeUndefined();
    });

    it("persists the open state of a section declared collapsed", async () => {
        const node = collapsibleNode({ collapsed: true });
        const first = mount(OrielNodeRenderer, { props: { node } });
        expect(first.find('[aria-expanded="false"]').exists()).toBe(true);

        await first.find("button").trigger("click");

        const second = mount(OrielNodeRenderer, { props: { node } });
        expect(second.find('[aria-expanded="true"]').exists()).toBe(true);
    });

    it("stores nothing at all without the persistCollapsed opt-in", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: collapsibleNode({ persistCollapsed: undefined }) },
        });

        await wrapper.find("button").trigger("click");

        expect(storageKey()).toBeUndefined();
    });

    it("drops a stored value that is not a boolean and falls back to the declared state", async () => {
        // Sanitize on load: a stale shape, a hand-edited key, or another app's
        // collision must not decide whether the section is open.
        const probe = mount(OrielNodeRenderer, { props: { node: collapsibleNode() } });
        await probe.find("button").trigger("click");
        const key = storageKey() as string;

        for (const raw of ['"collapsed"', "1", "{}", "null", "not json at all"]) {
            window.localStorage.setItem(key, raw);

            const wrapper = mount(OrielNodeRenderer, { props: { node: collapsibleNode() } });
            expect(wrapper.find('[aria-expanded="true"]').exists()).toBe(true);
        }
    });

    it("keys separate sections separately, so one preference does not move the other", async () => {
        const about = mount(OrielNodeRenderer, { props: { node: collapsibleNode() } });
        await about.find("button").trigger("click");

        const other = mount(OrielNodeRenderer, {
            props: { node: collapsibleNode({ heading: "Something else" }) },
        });

        expect(other.find('[aria-expanded="true"]').exists()).toBe(true);
        expect(Object.keys(window.localStorage)).toHaveLength(1);
    });

    it("prefers an authored node key over the heading, so a reword keeps the preference", async () => {
        const keyed = (heading: string): OrielNode => ({
            type: "section",
            key: "users-about",
            props: { heading, collapsible: true, persistCollapsed: true },
            children: [textNode("Body")],
        });

        const before = mount(OrielNodeRenderer, { props: { node: keyed("About this table") } });
        await before.find("button").trigger("click");

        const after = mount(OrielNodeRenderer, { props: { node: keyed("About these records") } });

        expect(after.find('[aria-expanded="false"]').exists()).toBe(true);
    });
});

/*
 * Two layout properties that presence checks and axe both pass straight through. This layer
 * asserts the class composition and DOM shape that produce the geometry; the computed geometry is
 * asserted in the playground browser suite.
 */

describe("OrielTabs scroll axis", () => {
    it("scrolls the tab list on one axis only, and shows no scrollbar chrome", () => {
        // The list is a horizontal scroller by default. CSS Overflow promotes the untouched y axis
        // from visible to auto, which would turn the vendored trigger's 1px underline overhang
        // into a vertical scrollbar on a 32px strip, so the y axis is pinned; the x axis hides its
        // chrome because a classic 15px bar inside h-8 crushes the triggers.
        const wrapper = mount(OrielNodeRenderer, { props: { node: tabsNode() } });

        expect(wrapper.find('[data-slot="tabs-list"]').classes()).toEqual(
            expect.arrayContaining([
                "overflow-x-auto",
                "overflow-y-hidden",
                "[scrollbar-width:none]",
                "[&::-webkit-scrollbar]:hidden",
                "[&_[data-slot=tabs-trigger]]:after:hidden",
            ]),
        );
    });

    it("keeps the first tab reachable when the strip overflows", () => {
        // The vendored list centres its triggers, and a centred flex row that overflows spills
        // past its start edge, where no scroll reaches: the first tab drew clipped ("rsonal") at
        // 390 wide. Safe centring falls back to the start edge once the triggers overflow.
        const classes = mount(OrielNodeRenderer, { props: { node: tabsNode() } }).find('[data-slot="tabs-list"]').classes();

        expect(classes).toContain("justify-center-safe");
        expect(classes).not.toContain("justify-center");
    });

    it("carries no scroll or scrollbar classes at all when scrollable is off", () => {
        const node = tabsNode();
        node.props = { ...node.props, scrollable: false };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const classes = wrapper.find('[data-slot="tabs-list"]').classes();

        expect(classes).toContain("flex-wrap");
        expect(classes).not.toContain("overflow-x-auto");
        expect(classes).not.toContain("overflow-y-hidden");
        expect(classes).not.toContain("[scrollbar-width:none]");
    });
});

describe("OrielSection collapsed footer", () => {
    const withFooter = (props: Record<string, unknown>): OrielNode => ({
        type: "section",
        props: { heading: "About this table", collapsible: true, ...props },
        slots: { footer: [textNode("Remembered across visits.")] },
        children: [textNode("Body")],
    });

    it("takes the footer out of the DOM while collapsed, not merely out of sight", async () => {
        // The vendored card drops its bottom padding through has-data-[slot=card-footer]:pb-0, a
        // DOM-presence selector. A v-show footer stays in the DOM at display:none, so the card
        // would lose its padding for a footer adding no height. Presence has to track visibility.
        const wrapper = mount(OrielNodeRenderer, { props: { node: withFooter({ collapsed: true }) } });

        expect(wrapper.find('[aria-expanded="false"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="card-footer"]').exists()).toBe(false);

        await wrapper.find("button").trigger("click");

        expect(wrapper.find('[data-slot="card-footer"]').text()).toContain("Remembered across visits.");
    });

    it("keeps the footer of a non-collapsible section, which is always open", () => {
        const node: OrielNode = {
            type: "section",
            props: { heading: "Member" },
            slots: { footer: [textNode("Last edited by Ada.")] },
            children: [textNode("Body")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="card-footer"]').exists()).toBe(true);
    });
});
