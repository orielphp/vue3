import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fire through the stubbed Inertia router so the tests stay hermetic and can
// observe the visit calls, matching the OrielAction suite.
const visit = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    router: {
        visit: (...args: unknown[]) => visit(...args),
    },
}));

import type { OrielNode } from "@/index";
import { OrielActionGroup } from "@/index";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

beforeEach(() => {
    visit.mockReset();
});

afterEach(() => {
    document.body
        .querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"]')
        .forEach((node) => node.remove());
});

function groupNode(children: OrielNode[], props: Record<string, unknown> = {}): OrielNode {
    return {
        type: "action-group",
        props: { translations: { openMenu: "Open menu" }, ...props },
        children,
    };
}

function mountGroup(node: OrielNode) {
    return mount(OrielActionGroup, { attachTo: document.body, props: { node } });
}

async function openMenu(wrapper: ReturnType<typeof mount>): Promise<void> {
    await wrapper.get("button").trigger("click");
    await flushPromises();
}

function menuItems(): HTMLElement[] {
    return Array.from(document.body.querySelectorAll('[data-slot="dropdown-menu-item"]'));
}

function menuItem(label: string): HTMLElement {
    const found = menuItems().find((item) => item.textContent?.trim() === label);

    if (found === undefined) {
        throw new Error(`No menu item labelled "${label}". Found: ${menuItems().map((i) => i.textContent?.trim()).join(", ")}`);
    }

    return found;
}

describe("OrielActionGroup trigger", () => {
    it("renders a ghost ellipsis icon trigger with the localized accessible name", () => {
        const wrapper = mountGroup(groupNode([{ type: "action", props: { label: "Archive", action: "/archive" } }]));

        const trigger = wrapper.get("button");
        expect(trigger.attributes("aria-haspopup")).toBe("menu");
        expect(trigger.attributes("aria-label")).toBe("Open menu");
        expect(trigger.find("svg").exists()).toBe(true);

        wrapper.unmount();
    });

    it("renders a visible text trigger when a label is set", () => {
        const wrapper = mountGroup(
            groupNode([{ type: "action", props: { label: "Archive", action: "/archive" } }], { label: "More actions" }),
        );

        const trigger = wrapper.get("button");
        expect(trigger.text()).toContain("More actions");
        expect(trigger.attributes("aria-label")).toBeUndefined();

        wrapper.unmount();
    });
});

describe("OrielActionGroup menu", () => {
    it("opens the portalled menu and lists its items", async () => {
        const wrapper = mountGroup(
            groupNode([
                { type: "action", props: { label: "Send reminder", action: "/remind" } },
                { type: "action", props: { label: "Archive", action: "/archive" } },
            ]),
        );

        await openMenu(wrapper);

        expect(document.body.querySelector('[data-slot="dropdown-menu-content"]')).not.toBeNull();
        expect(menuItems().map((item) => item.textContent?.trim())).toEqual(["Send reminder", "Archive"]);

        wrapper.unmount();
    });

    it("navigates when a url item is selected", async () => {
        const wrapper = mountGroup(groupNode([{ type: "action", props: { label: "View", url: "/members/7" } }]));

        await openMenu(wrapper);
        menuItem("View").click();
        await flushPromises();

        expect(visit).toHaveBeenCalledWith("/members/7");

        wrapper.unmount();
    });

    it("opens a new tab when a url item requests it", async () => {
        const open = vi.spyOn(window, "open").mockImplementation(() => null);
        const wrapper = mountGroup(
            groupNode([{ type: "action", props: { label: "Docs", url: "/docs", urlInNewTab: true } }]),
        );

        await openMenu(wrapper);
        menuItem("Docs").click();
        await flushPromises();

        expect(visit).not.toHaveBeenCalled();
        expect(open).toHaveBeenCalledWith("/docs", "_blank", "noopener");

        open.mockRestore();
        wrapper.unmount();
    });

    it("posts when an action item is selected", async () => {
        const wrapper = mountGroup(
            groupNode([{ type: "action", props: { label: "Archive", action: "/members/7/archive", method: "delete" } }]),
        );

        await openMenu(wrapper);
        menuItem("Archive").click();
        await flushPromises();

        expect(visit).toHaveBeenCalledOnce();
        expect(visit.mock.calls[0]?.[0]).toBe("/members/7/archive");
        expect(visit.mock.calls[0]?.[1]).toMatchObject({ method: "delete", preserveScroll: true });

        wrapper.unmount();
    });

    it("maps a danger item to the destructive item variant and a disabled item to a disabled item", async () => {
        const wrapper = mountGroup(
            groupNode([
                { type: "action", props: { label: "Delete", action: "/x", color: "danger" } },
                { type: "action", props: { label: "Locked", action: "/y", disabled: true } },
            ]),
        );

        await openMenu(wrapper);

        expect(menuItem("Delete").getAttribute("data-variant")).toBe("destructive");
        expect(menuItem("Locked").getAttribute("aria-disabled")).toBe("true");

        wrapper.unmount();
    });

    it("renders a nested group as a labelled section with a separator", async () => {
        const wrapper = mountGroup(
            groupNode([
                { type: "action", props: { label: "Send reminder", action: "/remind" } },
                {
                    type: "action-group",
                    props: { label: "Danger zone" },
                    children: [{ type: "action", props: { label: "Deactivate", action: "/off", color: "danger" } }],
                },
            ]),
        );

        await openMenu(wrapper);

        const sectionLabel = document.body.querySelector('[data-slot="dropdown-menu-label"]');
        expect(sectionLabel?.textContent?.trim()).toBe("Danger zone");
        expect(document.body.querySelector('[data-slot="dropdown-menu-separator"]')).not.toBeNull();
        expect(menuItem("Deactivate").getAttribute("data-variant")).toBe("destructive");

        wrapper.unmount();
    });

    it("skips an unsupported child type and warns in development", async () => {
        const wrapper = mountGroup(
            groupNode([
                { type: "action", props: { label: "Send reminder", action: "/remind" } },
                { type: "heading", props: { content: "not an action" } },
            ]),
        );

        await openMenu(wrapper);

        expect(menuItems().map((item) => item.textContent?.trim())).toEqual(["Send reminder"]);
        expect(spies.warn).toHaveBeenCalled();
        expect(spies.warn.mock.calls.some((call) => String(call[0]).includes("heading"))).toBe(true);
        spies.warn.mockClear();

        wrapper.unmount();
    });
});

describe("OrielActionGroup confirmation", () => {
    const confirmingGroup = () =>
        groupNode([
            {
                type: "action",
                props: {
                    label: "Deactivate",
                    action: "/deactivate",
                    color: "danger",
                    modal: { heading: "Deactivate this user?", submitLabel: "Yes, deactivate", cancelLabel: "Keep active" },
                    confirm: true,
                },
            },
        ]);

    it("opens a hoisted dialog on select without firing", async () => {
        const wrapper = mountGroup(confirmingGroup());

        await openMenu(wrapper);
        menuItem("Deactivate").click();
        await flushPromises();

        expect(visit).not.toHaveBeenCalled();
        const dialog = document.body.querySelector('[data-slot="alert-dialog-content"]');
        expect(dialog).not.toBeNull();
        expect(document.body.querySelector('[data-slot="alert-dialog-title"]')?.textContent).toContain(
            "Deactivate this user?",
        );

        wrapper.unmount();
    });

    it("fires nothing when the dialog is cancelled", async () => {
        const wrapper = mountGroup(confirmingGroup());

        await openMenu(wrapper);
        menuItem("Deactivate").click();
        await flushPromises();

        (document.body.querySelector('[data-slot="alert-dialog-cancel"]') as HTMLElement).click();
        await flushPromises();

        expect(visit).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    it("posts the action when the dialog is confirmed", async () => {
        const wrapper = mountGroup(confirmingGroup());

        await openMenu(wrapper);
        menuItem("Deactivate").click();
        await flushPromises();

        (document.body.querySelector('[data-slot="alert-dialog-action"]') as HTMLElement).click();
        await flushPromises();

        expect(visit).toHaveBeenCalledOnce();
        expect(visit.mock.calls[0]?.[0]).toBe("/deactivate");

        wrapper.unmount();
    });
});
