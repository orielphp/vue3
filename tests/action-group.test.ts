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
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import { consoleSpies } from "./console-guard";

const spies = consoleSpies;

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

        expect(visit).toHaveBeenCalledWith("/members/7", expect.objectContaining({ onHttpException: expect.any(Function) }));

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

    // Playground HrDepartmentsTest "deactivates a department at once from the row menu, with no confirmation".
    it("posts a menu item without a confirmation at once, opening no dialog", async () => {
        const wrapper = mountGroup(groupNode([{ type: "action", props: { label: "Deactivate", action: "/departments/1/deactivate" } }]));

        await openMenu(wrapper);
        menuItem("Deactivate").click();
        await flushPromises();

        expect(visit).toHaveBeenCalledOnce();
        expect(visit.mock.calls[0]?.[0]).toBe("/departments/1/deactivate");
        expect(visit.mock.calls[0]?.[1]).toMatchObject({ method: "post" });
        expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
        expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();

        wrapper.unmount();
    });

    // v5 tints a grouped item by its action's colour, text and icon together; the icon inherits the
    // item's colour. An item with no colour, or gray, keeps the menu's foreground, as v5's gray item.
    it("tints a primary, success, warning or info item by its colour", async () => {
        const wrapper = mountGroup(
            groupNode([
                { type: "action", props: { label: "Publish", action: "/a", color: "success", icon: "check" } },
                { type: "action", props: { label: "Hold", action: "/b", color: "warning" } },
                { type: "action", props: { label: "Inspect", action: "/c", color: "info" } },
                { type: "action", props: { label: "Plain", action: "/d", color: "gray" } },
                { type: "action", props: { label: "Default", action: "/e" } },
                { type: "action", props: { label: "Feature", action: "/f", color: "primary" } },
            ]),
        );

        await openMenu(wrapper);

        expect(menuItem("Publish").classList).toContain("text-success");
        expect(menuItem("Publish").querySelector("svg")?.getAttribute("class") ?? "").not.toMatch(/text-/);
        expect(menuItem("Hold").classList).toContain("text-warning-text");
        expect(menuItem("Inspect").classList).toContain("text-info");
        expect([...menuItem("Plain").classList].some((name) => name.startsWith("text-muted"))).toBe(false);
        expect(menuItem("Default").getAttribute("data-variant")).toBe("default");
        expect([...menuItem("Default").classList].some((name) => name === "text-primary")).toBe(false);
        // v5's item takes an explicit primary as any other colour; core sends it only for a grouped item.
        expect(menuItem("Feature").classList).toContain("text-primary");

        wrapper.unmount();
    });

    // A nested group renders as a submenu: the trigger appears at this level and the items live
    // behind it. A stray label here would mean a labelled-section reading survived.
    it("renders a nested group as a submenu trigger, not a labelled section", async () => {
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

        const trigger = document.body.querySelector('[data-slot="dropdown-menu-sub-trigger"]');

        expect(trigger?.textContent?.trim()).toBe("Danger zone");
        expect(document.body.querySelector('[data-slot="dropdown-menu-label"]')).toBeNull();
        expect(document.body.querySelector('[data-slot="dropdown-menu-separator"]')).toBeNull();

        // The submenu's own items are not in the DOM until it opens, which is the
        // substantive difference from a section and the reason the item-level
        // assertion moves into the opened state below.
        expect(menuItems().map((item) => item.textContent?.trim())).toEqual(["Send reminder"]);

        wrapper.unmount();
    });

    it("opens a submenu on ArrowRight and reveals its items", async () => {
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

        const trigger = document.body.querySelector<HTMLElement>('[data-slot="dropdown-menu-sub-trigger"]')!;

        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        await flushPromises();

        expect(menuItem("Deactivate").getAttribute("data-variant")).toBe("destructive");

        wrapper.unmount();
    });

    // dropdown(false) splices the children into this menu with no heading, v5's own flatten,
    // fenced with separators. The absent label is what distinguishes it from a section, so it is
    // asserted.
    it("splices a flattened group into this menu, unlabelled and fenced", async () => {
        const wrapper = mountGroup(
            groupNode([
                { type: "action", props: { label: "Send reminder", action: "/remind" } },
                {
                    type: "action-group",
                    props: { dropdown: false },
                    children: [{ type: "action", props: { label: "Archive", action: "/archive" } }],
                },
            ]),
        );

        await openMenu(wrapper);

        expect(menuItems().map((item) => item.textContent?.trim())).toEqual(["Send reminder", "Archive"]);
        expect(document.body.querySelector('[data-slot="dropdown-menu-label"]')).toBeNull();
        expect(document.body.querySelector('[data-slot="dropdown-menu-separator"]')).not.toBeNull();
        expect(document.body.querySelector('[data-slot="dropdown-menu-sub-trigger"]')).toBeNull();

        wrapper.unmount();
    });

    // Depth is unbounded, so the recursion has to recurse rather than special-case one level.
    it("nests a submenu inside a submenu", async () => {
        const wrapper = mountGroup(
            groupNode([
                {
                    type: "action-group",
                    props: { label: "More" },
                    children: [
                        {
                            type: "action-group",
                            props: { label: "Danger zone" },
                            children: [{ type: "action", props: { label: "Deactivate", action: "/off" } }],
                        },
                    ],
                },
            ]),
        );

        await openMenu(wrapper);

        const outer = document.body.querySelector<HTMLElement>('[data-slot="dropdown-menu-sub-trigger"]')!;
        expect(outer.textContent?.trim()).toBe("More");

        outer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        await flushPromises();

        const triggers = Array.from(
            document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-sub-trigger"]'),
        ).map((node) => node.textContent?.trim());

        expect(triggers).toContain("Danger zone");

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

describe("the author's trigger bag", () => {
    const item = (label: string): OrielNode => ({ type: "action", props: { label, action: "/x" } });

    it("reaches a labelled trigger as written, the class layered on the renderer's own", () => {
        const wrapper = mountGroup(
            groupNode([item("Archive")], { label: "Manage", extraAttributes: { "data-testid": "menu-trigger", onclick: "void 0", class: "author-class" } }),
        );
        const trigger = wrapper.get("button");

        expect(trigger.attributes("data-testid")).toBe("menu-trigger");
        expect(trigger.attributes("onclick")).toBe("void 0");
        expect(trigger.classes()).toContain("author-class");
        expect(trigger.classes()).toContain("gap-1");
    });

    it("reaches the icon trigger of a group with no label, and a plain group draws none of it", () => {
        const bagged = mountGroup(groupNode([item("Archive")], { extraAttributes: { "data-testid": "icon-trigger" } }));
        const plain = mountGroup(groupNode([item("Archive")]));

        expect(bagged.get("button").attributes("data-testid")).toBe("icon-trigger");
        expect(bagged.get("button").attributes("aria-label")).toBe("Open menu");
        expect(plain.get("button").attributes("data-testid")).toBeUndefined();
    });

    it("lets the author's key beat the renderer's own on the trigger", () => {
        const wrapper = mountGroup(groupNode([item("Archive")], { extraAttributes: { "aria-label": "Row menu" } }));

        expect(wrapper.get("button").attributes("aria-label")).toBe("Row menu");
    });

    it("reaches a nested group's submenu trigger and not its parent's trigger or its items", async () => {
        const wrapper = mountGroup(
            groupNode(
                [
                    { type: "action-group", props: { label: "More", extraAttributes: { "data-testid": "submenu-trigger" } }, children: [item("Inner")] },
                    item("Outer"),
                ],
                { label: "Manage" },
            ),
        );

        await openMenu(wrapper);

        const sub = document.body.querySelector('[data-slot="dropdown-menu-sub-trigger"]')!;

        expect(sub.getAttribute("data-testid")).toBe("submenu-trigger");
        expect(wrapper.get("button").attributes("data-testid")).toBeUndefined();
        expect(menuItem("Outer").getAttribute("data-testid")).toBeNull();
    });

    // R3-08: v5 merges an action's extra attributes onto its grouped item (Action.php, ->merge($this->getExtraAttributes())).
    it("reaches a grouped action's own menu item, and only that item", async () => {
        const wrapper = mountGroup(
            groupNode([
                { type: "action", props: { label: "Archive", action: "/x", extraAttributes: { "data-testid": "archive-item", class: "author-class" } } },
                item("Plain"),
            ]),
        );

        await openMenu(wrapper);

        expect(menuItem("Archive").getAttribute("data-testid")).toBe("archive-item");
        expect(menuItem("Archive").classList).toContain("author-class");
        expect(menuItem("Plain").getAttribute("data-testid")).toBeNull();
    });

    it("keeps the trigger a plain button, so a bag cannot make it submit the enclosing form", () => {
        const wrapper = mountGroup(groupNode([item("Archive")], { label: "Manage", extraAttributes: { type: "submit" } }));

        expect(wrapper.get("button").attributes("type")).toBe("button");
    });
});

describe("dropdown alignment", () => {
    const item = (label: string): OrielNode => ({ type: "action", props: { label, action: "/x" } });

    it("centres the menu on a bare side, as v5's x-float placement does", async () => {
        const wrapper = mountGroup(groupNode([item("Archive")], { dropdownSide: "top" }));

        await openMenu(wrapper);

        const content = document.body.querySelector('[data-slot="dropdown-menu-content"]')!;

        expect(content.getAttribute("data-align")).toBe("center");
    });

    it("keeps the vendored end alignment when neither side nor align is set", async () => {
        const wrapper = mountGroup(groupNode([item("Archive")]));

        await openMenu(wrapper);

        const content = document.body.querySelector('[data-slot="dropdown-menu-content"]')!;

        expect(content.getAttribute("data-align")).toBe("end");
    });
});
