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

        expect(toolbar.classes()).toEqual(expect.arrayContaining(["rounded-lg", "ring-1", "ring-border"]));
        expect(toolbar.classes()).toContain("[&>*:not(:first-child)]:rounded-l-none");
        expect(toolbar.classes()).toContain("[&>*:not(:last-child)]:rounded-r-none");
        expect(toolbar.classes()).toContain("[&>*:not(:first-child)]:shadow-[-1px_0_0_0_var(--border)]");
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
