import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// A key binding on an action group's item works as it does on a button. v5's grouped action
// binds its own list item, which stays in the DOM while the menu is closed.
const hoisted = vi.hoisted(() => ({ visit: vi.fn(), post: vi.fn() }));

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    router: { visit: hoisted.visit, post: hoisted.post, get: vi.fn(), on: () => () => {} },
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const mounted: Array<ReturnType<typeof mount>> = [];

beforeEach(() => {
    hoisted.visit.mockReset();
});

afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    document.body.innerHTML = "";
});

function group(children: OrielNode[]): OrielNode {
    return { type: "action-group", props: { translations: { openMenu: "Open menu" } }, children };
}

async function render(node: OrielNode): Promise<void> {
    mounted.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
    await flushPromises();
}

function press(key: string, modifiers: Partial<KeyboardEventInit> = {}): void {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...modifiers }));
}

it("fires a group item's key binding with its menu closed, as a button's fires", async () => {
    await render(group([{ type: "action", props: { label: "Archive", url: "/projects/archive", keyBindings: ["mod+e"] } }]));

    press("e", { metaKey: true });
    await flushPromises();

    expect(hoisted.visit).toHaveBeenCalledTimes(1);
    expect(hoisted.visit.mock.calls[0]![0]).toBe("/projects/archive");
});

// The binding selects the item without drawing the menu. The positive control opens the menu by its
// trigger, so the absent content is the binding's doing rather than a selector that never matches.
it("leaves the menu closed when a group item's key binding fires", async () => {
    await render(group([{ type: "action", props: { label: "Archive", url: "/projects/archive", keyBindings: ["mod+e"] } }]));
    const trigger = document.body.querySelector<HTMLElement>('button[aria-haspopup="menu"]')!;

    press("e", { metaKey: true });
    await flushPromises();

    expect(hoisted.visit).toHaveBeenCalledTimes(1);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.querySelector('[data-slot="dropdown-menu-content"]')).toBeNull();

    trigger.click();
    await flushPromises();

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.querySelector('[data-slot="dropdown-menu-content"]')).not.toBeNull();
});

it("fires an item in a submenu, and only the item whose binding was pressed", async () => {
    await render(
        group([
            { type: "action", props: { label: "Archive", url: "/projects/archive", keyBindings: ["mod+e"] } },
            { type: "action-group", props: { label: "More" }, children: [{ type: "action", props: { label: "Export", url: "/projects/export", keyBindings: ["mod+j"] } }] },
        ]),
    );

    press("j", { metaKey: true });
    await flushPromises();

    expect(hoisted.visit).toHaveBeenCalledTimes(1);
    expect(hoisted.visit.mock.calls[0]![0]).toBe("/projects/export");
});

it("leaves a disabled item's binding silent, beside an enabled one that fires", async () => {
    await render(
        group([
            { type: "action", props: { label: "Archive", url: "/projects/archive", keyBindings: ["mod+e"], disabled: true } },
            { type: "action", props: { label: "Export", url: "/projects/export", keyBindings: ["mod+j"] } },
        ]),
    );

    press("e", { metaKey: true });
    press("j", { metaKey: true });
    await flushPromises();

    expect(hoisted.visit).toHaveBeenCalledTimes(1);
    expect(hoisted.visit.mock.calls[0]![0]).toBe("/projects/export");
});

it("opens a confirming item's dialog rather than firing it unconfirmed", async () => {
    await render(group([{ type: "action", props: { label: "Delete", action: "/projects/delete", keyBindings: ["mod+d"], confirm: true, modal: { heading: "Delete it?" } } }]));

    press("d", { metaKey: true });
    await flushPromises();

    expect(hoisted.visit).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Delete it?");
});

// A second item's binding pressed under an open confirmation must not swap the item being
// confirmed, or the confirm fires the other one.
it("keeps the confirmation it opened when another item's binding is pressed under it", async () => {
    await render(
        group([
            { type: "action", props: { label: "Delete D", action: "/d", keyBindings: ["mod+d"], confirm: true, modal: { heading: "Delete D?" } } },
            { type: "action", props: { label: "Delete E", action: "/e", keyBindings: ["mod+e"], confirm: true, modal: { heading: "Delete E?" } } },
        ]),
    );

    press("d", { metaKey: true });
    await flushPromises();
    press("e", { metaKey: true });
    await flushPromises();

    expect(document.body.textContent).toContain("Delete D?");
    expect(document.body.textContent).not.toContain("Delete E?");
});
