import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

const visit = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    router: {
        visit: (...args: unknown[]) => visit(...args),
    },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielTableRowActions from "@/components/table/OrielTableRowActions.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// ADR-0148: buttonGroup() draws the group's actions inline as one segmented toolbar, as v5's
// ActionGroup::toEmbeddedHtml() does, with no dropdown trigger.

function buttonGroup(props: Record<string, unknown> = {}): OrielNode {
    return {
        type: "action-group",
        props: { buttonGroup: true, ...props },
        children: [
            { type: "action", props: { label: "Edit", url: "/posts/1/edit" } },
            { type: "action", props: { label: "Duplicate", action: "/posts/1/duplicate" } },
            { type: "action", props: { label: "Archive", action: "/posts/1/archive" } },
        ],
    };
}

const mounted: ReturnType<typeof mount>[] = [];

function draw(node: OrielNode) {
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
    mounted.push(wrapper);

    return wrapper;
}

function buttons(toolbar: Element): HTMLButtonElement[] {
    return [...toolbar.querySelectorAll<HTMLButtonElement>(":scope > button")];
}

// From the focused button, as a real key press is: the toolbar reads which button it came from.
function press(key: string): void {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
});

describe("an action group drawn as a button group", () => {
    it("draws its actions inline as buttons in one toolbar, with no menu trigger", () => {
        const toolbar = draw(buttonGroup({ label: "Post actions" })).get('[role="toolbar"]');

        expect(toolbar.attributes("data-slot")).toBe("button-group");
        expect(toolbar.attributes("aria-label")).toBe("Post actions");
        expect(buttons(toolbar.element).map((button) => button.textContent?.trim())).toEqual(["Edit", "Duplicate", "Archive"]);
        expect(document.querySelector('[data-slot="dropdown-menu-trigger"]')).toBeNull();
    });

    it("leaves an unlabelled toolbar unnamed, each button named by its own label", () => {
        const toolbar = draw(buttonGroup()).get('[role="toolbar"]');

        expect(toolbar.attributes("aria-label")).toBeUndefined();
        expect(buttons(toolbar.element).map((button) => button.textContent?.trim())).toEqual(["Edit", "Duplicate", "Archive"]);
    });

    it("rounds only the outer ends of the run and draws a divider before every inner button", () => {
        const toolbar = draw(buttonGroup()).get('[role="toolbar"]');

        expect(toolbar.classes()).toEqual(expect.arrayContaining(["rounded-lg", "ring-1", "ring-black/10"]));
        // Logical sides, so a right to left page rounds its visually outer ends; the vendored
        // horizontal variant's physical sides are left off.
        expect(toolbar.classes()).toEqual(expect.arrayContaining(["[&>*:not(:first-child)]:rounded-s-none", "[&>*:not(:last-child)]:rounded-e-none", "[&>*:not(:first-child)]:border-s-0"]));
        expect(toolbar.classes()).not.toContain("[&>*:not(:first-child)]:rounded-l-none");
        expect(toolbar.classes()).toContain("[&>*:not(:first-child)]:shadow-[-1px_0_0_0_rgb(0_0_0/0.1)]");
        expect(toolbar.classes()).toContain("rtl:[&>*:not(:first-child)]:shadow-[1px_0_0_0_rgb(0_0_0/0.1)]");
    });

    it("draws a gray child as v5's white segment, and keeps a coloured child's own surface", () => {
        const node = buttonGroup();
        node.children![0]!.props!.color = "gray";
        node.children![1]!.props!.color = "danger";

        const toolbar = draw(node).get('[role="toolbar"]');
        const [gray, danger, plain] = buttons(toolbar.element);

        expect(gray!.classList.contains("bg-background")).toBe(true);
        expect(gray!.classList.contains("dark:bg-white/5")).toBe(true);
        expect(gray!.classList.contains("bg-secondary")).toBe(false);
        // POSITIVE CONTROL: the coloured and default children keep their own fills.
        expect([danger, plain].map((button) => button!.classList.contains("bg-background"))).toEqual([false, false]);
        expect(plain!.classList.contains("bg-primary")).toBe(true);
    });

    it("draws v5's dark divider and ring", () => {
        const toolbar = draw(buttonGroup()).get('[role="toolbar"]');

        expect(toolbar.classes()).toEqual(expect.arrayContaining(["dark:ring-white/20", "dark:[&>*:not(:first-child)]:shadow-[-1px_0_0_0_rgb(255_255_255/0.2)]", "dark:rtl:[&>*:not(:first-child)]:shadow-[1px_0_0_0_rgb(255_255_255/0.2)]"]));
    });

    it("keeps one tab stop and moves it with the arrow keys, Home and End", () => {
        const toolbar = draw(buttonGroup()).get('[role="toolbar"]');
        const [edit, duplicate, archive] = buttons(toolbar.element);

        expect([edit, duplicate, archive].map((button) => button!.tabIndex)).toEqual([0, -1, -1]);

        edit!.focus();
        press("ArrowRight");
        expect(document.activeElement).toBe(duplicate);
        expect([edit, duplicate, archive].map((button) => button!.tabIndex)).toEqual([-1, 0, -1]);

        press("End");
        expect(document.activeElement).toBe(archive);

        press("ArrowRight");
        expect(document.activeElement).toBe(edit);

        press("ArrowLeft");
        expect(document.activeElement).toBe(archive);

        press("Home");
        expect(document.activeElement).toBe(edit);
    });

    it("skips a disabled button for the tab stop", () => {
        const node = buttonGroup();
        node.children![0] = { type: "action", props: { label: "Edit", url: "/posts/1/edit", disabled: true } };

        const toolbar = draw(node).get('[role="toolbar"]');

        expect(buttons(toolbar.element).map((button) => button.tabIndex)).toEqual([-1, 0, -1]);
    });

    it("draws a nested group as its own menu trigger inside the run", () => {
        const node = buttonGroup();
        node.children!.push({ type: "action-group", props: { label: "More" }, children: [{ type: "action", props: { label: "Delete", action: "/posts/1" } }] });

        const toolbar = draw(node).get('[role="toolbar"]');
        const last = buttons(toolbar.element).at(-1)!;

        expect(last.getAttribute("data-slot")).toBe("dropdown-menu-trigger");
        expect(last.textContent?.trim()).toBe("More");
    });

    it("keeps the dropdown when the flag is absent", () => {
        const node = buttonGroup();
        delete node.props!.buttonGroup;

        draw(node);

        expect(document.querySelector('[role="toolbar"]')).toBeNull();
        expect(document.querySelector('[data-slot="dropdown-menu-trigger"]')).not.toBeNull();
    });
});

describe("a button group in a table row", () => {
    it("draws its children at the row's compact size, uncoloured ones as ghosts like the row's other actions", () => {
        const group = buttonGroup();
        group.children![2] = { type: "action", props: { label: "Archive", action: "/posts/1/archive", color: "danger" } };

        const wrapper = mount(OrielTableRowActions, {
            props: { rowKey: "1", actions: [{ type: "action", props: { label: "View", url: "/posts/1" } }, group] as never },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const lone = wrapper.get('button:not([role="toolbar"] button)');
        const [edit, duplicate, archive] = buttons(wrapper.get('[role="toolbar"]').element);

        expect(lone.classes()).toEqual(expect.arrayContaining(["h-7", "bg-transparent"]));
        expect([edit, duplicate, archive].map((button) => button!.classList.contains("h-7"))).toEqual([true, true, true]);
        expect([edit, duplicate].map((button) => button!.classList.contains("bg-transparent"))).toEqual([true, true]);
        // An explicit colour keeps its surface, as a lone row action's does.
        expect(archive!.classList.contains("bg-transparent")).toBe(false);
    });
});
