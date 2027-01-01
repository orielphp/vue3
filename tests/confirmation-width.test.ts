import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

const mounted: Array<ReturnType<typeof mount>> = [];

afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

});

async function openConfirmation(modal: Record<string, unknown>): Promise<HTMLElement> {
    const node: OrielNode = { type: "action", key: "delete", props: { label: "Delete", action: "/projects/7", confirm: true, modal: { heading: "Delete?", ...modal } } };
    mounted.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
    await flushPromises();
    [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Delete")!.click();
    await flushPromises();

    return document.body.querySelector<HTMLElement>('[role="alertdialog"]')!;
}

// v5's getModalWidth() (actions/src/Concerns/CanOpenModal.php:662-673): the action's own width,
// else md for a confirmation (ADR-0018 amendment of 2026-11-30).
it("draws a confirmation at v5's md", async () => {
    const dialog = await openConfirmation({});

    expect(dialog.className).toContain("data-[size=default]:sm:max-w-md");
});

it("honours the confirmation's modalWidth()", async () => {
    const dialog = await openConfirmation({ width: "2xl" });

    expect(dialog.className).toContain("data-[size=default]:sm:max-w-2xl");
    expect(dialog.className).not.toContain("data-[size=default]:sm:max-w-md");
});

it("bounds a confirmation to the viewport and scrolls one whose content is taller", async () => {
    const dialog = await openConfirmation({});

    expect([...dialog.classList]).toEqual(expect.arrayContaining(["max-h-[calc(100dvh-var(--spacing)*8)]", "overflow-y-auto"]));
});
