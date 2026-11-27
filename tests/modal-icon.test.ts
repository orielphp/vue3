import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// modalIcon() and modalIconColor() (ADR-0160): the icon in the header of a confirmation and of a
// form modal, coloured by modalIconColor(), else the action's colour, else primary, as in v5.
const mounted: Array<ReturnType<typeof mount>> = [];

afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    document.body.innerHTML = "";
});

async function open(node: OrielNode): Promise<Element> {
    mounted.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
    await flushPromises();
    [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === node.props?.label)!.click();
    await flushPromises();

    return document.body.querySelector('[role="alertdialog"], [role="dialog"]')!;
}

it("draws the icon in a confirmation's header, in the action's colour when none is set", async () => {
    const dialog = await open({ type: "action", props: { label: "Delete", action: "/p/7", color: "danger", confirm: true, modal: { icon: "triangle-alert" } } });
    const media = dialog.querySelector('[data-slot="modal-icon"]')!;

    expect(media.querySelector("svg")).not.toBeNull();
    expect(media.className).toContain("text-destructive");
    expect(media.getAttribute("aria-hidden")).toBe("true");
});

it("draws the icon in a form modal's header in modalIconColor()", async () => {
    const node: OrielNode = {
        type: "action",
        props: { label: "Ship", action: "/p/7/ship", modal: { icon: "info", iconColor: "success" } },
        children: [{ type: "text-input", props: { name: "note", label: "Note" } }],
    };

    mounted.push(mount(OrielModal, { props: { node, chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" } }, attachTo: document.body }));
    await flushPromises();

    expect(document.body.querySelector('[data-slot="modal-icon"]')!.className).toContain("text-success");
});

it("draws no icon box without an icon", async () => {
    const dialog = await open({ type: "action", props: { label: "Delete", action: "/p/7", confirm: true, modal: {} } });

    expect(dialog.querySelector('[role="alertdialog"] h2, h2')).not.toBeNull();
    expect(dialog.querySelector('[data-slot="modal-icon"]')).toBeNull();
});

// The glyphs core's built in confirmations send (ADR-0163): delete and force delete, restore, and
// detach and dissociate.
it.each(["trash-2", "undo-2", "x"])("draws the %s glyph a built in confirmation sends", async (icon) => {
    const dialog = await open({ type: "action", props: { label: "Delete", action: "/p/7", confirm: true, modal: { icon } } });

    expect(dialog.querySelector('[data-slot="modal-icon"] svg')).not.toBeNull();
});
