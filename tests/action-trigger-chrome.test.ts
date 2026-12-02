import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The trigger chrome: icon(), iconPosition(), iconButton(), tooltip() and size() on an
// action's button, a group's trigger and a menu item.
const visit = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    router: {
        visit: (...args: unknown[]) => visit(...args),
    },
}));

import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import type { OrielNode } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

beforeEach(() => {
    visit.mockReset();
});

afterEach(() => {
    document.body
        .querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"], [data-slot="tooltip-content"]')
        .forEach((node) => node.remove());
});

function mountAction(props: Record<string, unknown>, hostClass?: string) {
    return mount(OrielAction, { attachTo: document.body, props: { node: { type: "action", props }, class: hostClass } });
}

function mountGroup(props: Record<string, unknown>, children: OrielNode[] = [{ type: "action", props: { label: "Archive", action: "/archive" } }]) {
    return mount(OrielActionGroup, {
        attachTo: document.body,
        props: { node: { type: "action-group", props: { translations: { openMenu: "Open menu" }, ...props }, children } },
    });
}

// The tooltip's visible text, once its trigger takes keyboard focus: the property a reader sees.
// The content also holds reka's visually hidden role="tooltip" copy, the accessible description,
// which is set aside here and asserted on its own.
async function tooltipOnFocus(trigger: Element): Promise<string | undefined> {
    trigger.dispatchEvent(new FocusEvent("focus"));
    await flushPromises();

    const content = document.body.querySelector('[data-slot="tooltip-content"]')?.cloneNode(true) as HTMLElement | undefined;
    content?.querySelector('[role="tooltip"]')?.remove();

    return content?.textContent?.trim();
}

describe("an action's trigger chrome", () => {
    it("draws its icon before the label, hidden from assistive technology", () => {
        const button = mountAction({ label: "Send", action: "/send", icon: "mail" }).get("button");
        const icon = button.get('[data-slot="action-icon"]');

        expect(icon.attributes("aria-hidden")).toBe("true");
        expect(button.element.firstElementChild).toBe(icon.element);
        expect(button.text()).toBe("Send");
    });

    it("draws the icon after the label on iconPosition after", () => {
        const button = mountAction({ label: "Send", action: "/send", icon: "mail", iconPosition: "after" }).get("button");

        expect(button.element.lastElementChild).toBe(button.get('[data-slot="action-icon"]').element);
    });

    it("draws an icon button as a square glyph whose accessible name stays the label", () => {
        const button = mountAction({ label: "Edit", url: "/edit", icon: "check", variant: "iconButton" }).get("button");

        expect(button.get(".sr-only").text()).toBe("Edit");
        expect(button.find('[data-slot="action-icon"]').exists()).toBe(true);
        expect(button.classes()).toEqual(expect.arrayContaining(["px-0", "aspect-square"]));
    });

    it("tooltips an icon button with its label when it has no tooltip of its own", async () => {
        const iconButton = mountAction({ label: "Edit", url: "/edit", icon: "check", variant: "iconButton" });

        expect(await tooltipOnFocus(iconButton.get("button").element)).toBe("Edit");
    });

    it("draws a tooltip on focus and draws none when it has none", async () => {
        const tipped = mountAction({ label: "Send", action: "/send", tooltip: "Sends the invoice" });
        const button = tipped.get("button").element;

        expect(await tooltipOnFocus(button)).toBe("Sends the invoice");
        expect(button.getAttribute("aria-describedby")).toBe(document.body.querySelector('[role="tooltip"]')?.id);

        tipped.unmount();
        const plain = mountAction({ label: "Send", action: "/send" });

        expect(plain.get("button").attributes("data-grace-area-trigger")).toBeUndefined();
        expect(await tooltipOnFocus(plain.get("button").element)).toBeUndefined();
    });

    it("keeps a confirming action's dialog trigger when it carries a tooltip", async () => {
        const wrapper = mountAction({ label: "Reset", action: "/reset", confirm: true, modal: { heading: "Reset?" }, tooltip: "Wipes the demo" });

        expect(wrapper.get("button").attributes("aria-haspopup")).toBe("dialog");
        expect(await tooltipOnFocus(wrapper.get("button").element)).toBe("Wipes the demo");
    });

    it("lets a declared size beat a compact host", () => {
        const button = mountAction({ label: "Send", action: "/send", size: "lg" }, "h-7 gap-1 px-2 text-xs").get("button");

        expect(button.classes()).toContain("h-9");
        expect(button.classes()).not.toContain("h-7");
        expect(mountAction({ label: "Send", action: "/send" }, "h-7 gap-1 px-2 text-xs").get("button").classes()).toContain("h-7");
    });

    it("keeps a disabled action with a tooltip focusable and inert, and a plain one disabled", async () => {
        const tipped = mountAction({ label: "Pay", action: "/pay", disabled: true, tooltip: "Already paid" }).get("button");

        expect(tipped.attributes("disabled")).toBeUndefined();
        expect(tipped.attributes("aria-disabled")).toBe("true");
        await tipped.trigger("click");
        expect(visit).not.toHaveBeenCalled();
        expect(await tooltipOnFocus(tipped.element)).toBe("Already paid");

        const plain = mountAction({ label: "Pay", action: "/pay", disabled: true }).get("button");
        expect(plain.attributes("disabled")).toBeDefined();
        expect(plain.attributes("aria-disabled")).toBeUndefined();

        await mountAction({ label: "Pay", action: "/pay", tooltip: "Charges the card" }).get("button").trigger("click");
        expect(visit).toHaveBeenCalledOnce();
    });

    it("colours an icon button's glyph rather than filling it", () => {
        const button = mountAction({ label: "Delete", action: "/delete", icon: "circle-x", variant: "iconButton", color: "danger" }).get("button");

        expect(button.attributes("data-variant")).toBe("ghost");
        expect(button.classes()).toContain("text-destructive");
    });
});

describe("a group's trigger chrome", () => {
    it("replaces the ellipsis with the group's icon", () => {
        const ellipsis = mountGroup({}).get('[data-slot="action-icon"]').classes();
        const icon = mountGroup({ icon: "funnel" }).get('[data-slot="action-icon"]').classes();

        expect(ellipsis.join(" ")).toContain("ellipsis");
        expect(icon.join(" ")).toContain("funnel");
    });

    it("draws a labelled group as an icon button named and tooltipped by its label", async () => {
        const trigger = mountGroup({ label: "Manage", variant: "iconButton" }).get('[data-slot="dropdown-menu-trigger"]');

        expect(trigger.attributes("aria-label")).toBe("Manage");
        expect(trigger.text()).toBe("");
        expect(await tooltipOnFocus(trigger.element)).toBe("Manage");
    });

    it("draws a labelled group's icon beside the label, after it on iconPosition after", () => {
        const trigger = mountGroup({ label: "Manage", icon: "funnel", iconPosition: "after" }).get('[data-slot="dropdown-menu-trigger"]');

        expect(trigger.text()).toBe("Manage");
        expect(trigger.element.lastElementChild).toBe(trigger.get('[data-slot="action-icon"]').element);
    });

    it("shows its tooltip text on focus, keeping the trigger's own slot and menu", async () => {
        const wrapper = mountGroup({ tooltip: "More actions" });
        const trigger = wrapper.get('[data-slot="dropdown-menu-trigger"]');

        expect(trigger.attributes("aria-haspopup")).toBe("menu");
        expect(await tooltipOnFocus(trigger.element)).toBe("More actions");
    });
});

describe("a menu item's chrome", () => {
    it("draws a grouped action's icon and tooltip", async () => {
        const wrapper = mountGroup({}, [{ type: "action", props: { label: "Archive", action: "/archive", icon: "inbox", tooltip: "Moves it out of sight" } }]);

        await wrapper.get("button").trigger("click");
        await flushPromises();

        const item = document.body.querySelector('[data-slot="dropdown-menu-item"]');

        expect(item?.querySelector('[data-slot="action-icon"]')?.getAttribute("aria-hidden")).toBe("true");
        expect(item?.textContent?.trim()).toBe("Archive");
        expect(item?.hasAttribute("data-grace-area-trigger")).toBe(true);
    });
});

describe("a standalone bulk action's chrome", () => {
    it("draws its icon button with the label as name and tooltip, and its icon beside a label", async () => {
        const { default: OrielBulkAction } = await import("@/components/table/OrielBulkAction.vue");
        const bulk = (props: Record<string, unknown>) =>
            mount(OrielBulkAction, {
                attachTo: document.body,
                props: { node: { type: "bulk-action", props: { label: "Delete", action: "/projects/bulk", ...props } }, payload: () => ({ records: ["7"] }) as never, count: 1 },
            }).get('[data-slot="bulk-action"]');

        const iconButton = bulk({ icon: "circle-x", variant: "iconButton" });
        expect(iconButton.get(".sr-only").text()).toBe("Delete");
        expect(await tooltipOnFocus(iconButton.element)).toBe("Delete");

        const labelled = bulk({ icon: "circle-x", size: "sm" });
        expect(labelled.text()).toBe("Delete");
        expect(labelled.element.firstElementChild?.getAttribute("data-slot")).toBe("action-icon");
        expect(labelled.classes()).toContain("h-7");
    });
});

// The trigger glyphs of core's built in actions (ADR-0163 amendment 4): view, edit, delete and
// force delete, restore, replicate, detach and dissociate, create and import in a menu.
it.each(["eye", "square-pen", "trash-2", "undo-2", "copy", "x", "plus", "upload"])("draws the %s glyph a built in action's trigger sends", (icon) => {
    const wrapper = mountAction({ label: "Act", action: "/act", icon });

    expect(wrapper.find('[data-slot="action-icon"]').exists()).toBe(true);

    wrapper.unmount();
});
