import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";

// The actions residue, member 5 (the 0b review's F5): a confirmation drew neither its modal content
// nor its footer actions, though core serializes both and v5's modal draws them for a confirmation
// as for any modal (`action-modal.blade.php:65-79`, the footer actions at `:16`).
vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { ACTION_SCOPE_PROP } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const mounted: Array<ReturnType<typeof mount>> = [];
const spies = {} as { post: MockInstance<typeof router.post>; visit: MockInstance<typeof router.visit> };

beforeEach(() => {
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {});
    spies.visit = vi.spyOn(router, "visit").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    document.body.innerHTML = "";
});

const slots = (key: string): OrielNode["slots"] => ({
    "modal-content": [{ type: "text", props: { content: "Its three tasks go with it." } }],
    "modal-content-footer": [{ type: "text", props: { content: "Nothing is recoverable." } }],
    "modal-footer-actions": [{ type: "action", props: { label: "Archive instead", url: `/projects/${key}/archive` } }],
});

function archive(extra: Record<string, unknown> = {}, key = "7"): OrielNode {
    return { type: "action", key: "delete", props: { label: "Delete", action: "/projects/7", confirm: true, modal: { heading: "Delete the project?" }, ...extra }, slots: slots(key) };
}

async function render(node: OrielNode): Promise<void> {
    mounted.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
    await flushPromises();
}

function button(label: string): HTMLButtonElement {
    return [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent?.trim() === label)!;
}

function expectDrawn(): void {
    const dialog = document.body.querySelector('[role="alertdialog"]')!;

    expect(dialog.querySelector('[data-slot="modal-content"]')?.textContent).toContain("Its three tasks go with it.");
    expect(dialog.querySelector('[data-slot="modal-content-footer"]')?.textContent).toContain("Nothing is recoverable.");
    expect([...dialog.querySelectorAll("button")].map((candidate) => candidate.textContent?.trim())).toContain("Archive instead");
}

it("draws a button's confirmation content, content footer and footer actions", async () => {
    await render(archive());

    button("Delete").click();
    await flushPromises();

    expectDrawn();
    button("Archive instead").click();
    await flushPromises();

    expect(spies.visit.mock.calls.at(-1)?.[0]).toBe("/projects/7/archive");
});

it("draws a group item's confirmation content too", async () => {
    await render({ type: "action-group", props: { translations: { openMenu: "Open menu" } }, children: [archive()] });

    document.body.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]')!.click();
    await flushPromises();
    [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === "Delete")!.click();
    await flushPromises();

    expectDrawn();
});

it("draws a withheld confirmation's content off its mount pass's answer, filled with its row", async () => {
    await render({ ...archive({ record: "7", reactive: "/projects/_oriel/reactive", opensAfterMount: true }), slots: undefined });

    button("Delete").click();
    await flushPromises();

    const options = spies.post.mock.calls[0]![2] as { onBeforeUpdate: (page: { props: Record<string, unknown> }) => void; onFinish: () => void };

    options.onBeforeUpdate({ props: { [ACTION_SCOPE_PROP]: { type: "action", key: "delete", props: { label: "Delete" }, slots: slots("{key}") } } });
    options.onFinish();
    await flushPromises();

    expectDrawn();
    button("Archive instead").click();
    await flushPromises();

    expect(spies.visit.mock.calls.at(-1)?.[0]).toBe("/projects/7/archive");
});

it("draws nothing beside the question for a confirmation with none, the positive control's twin", async () => {
    await render({ ...archive(), slots: undefined });

    button("Delete").click();
    await flushPromises();

    const dialog = document.body.querySelector('[role="alertdialog"]')!;

    expect(dialog.textContent).toContain("Delete the project?");
    expect(dialog.querySelector('[data-slot="modal-content"]')).toBeNull();
});

it("draws a bulk action's confirmation content too", async () => {
    const { default: OrielBulkAction } = await import("@/components/table/OrielBulkAction.vue");

    mounted.push(
        mount(OrielBulkAction, {
            props: { node: { type: "bulk-action", props: { label: "Delete", action: "/projects/bulk", confirm: true, modal: { heading: "Delete the project?" } }, slots: slots("7") }, payload: () => ({ records: ["7"] }) as never, count: 1 },
            attachTo: document.body,
        }),
    );
    await flushPromises();

    button("Delete").click();
    await flushPromises();

    expectDrawn();
});

// Review round one, S-F1: what a confirmation's content and footer draw carries the confirmation
// in its chain, as what a modal draws carries the modal, with the confirmation's sealed arguments.
it("carries the confirmation in the chain of what its footer draws, arguments and all", async () => {
    const node = archive({ arguments: "SEAL" });

    node.slots!["modal-footer-actions"] = [{ type: "action", props: { label: "Archive instead", action: "/projects/7/archive" } }];

    await render(node);

    button("Delete").click();
    await flushPromises();
    button("Archive instead").click();
    await flushPromises();

    const call = spies.visit.mock.calls.at(-1) ?? spies.post.mock.calls.at(-1);

    expect(JSON.stringify(call)).toContain('"_oriel_parents":[{"key":"delete","state":{},"arguments":"SEAL"}]');
});

it("carries each group item's own confirmation in the chain, whichever item was chosen", async () => {
    const first = { ...archive({ arguments: "SEAL-1" }), key: "first", props: { ...archive().props, label: "First", arguments: "SEAL-1" } };
    const second = { ...archive({ arguments: "SEAL-2" }), key: "second", props: { ...archive().props, label: "Second", arguments: "SEAL-2" } };

    for (const item of [first, second]) {
        item.slots = { "modal-footer-actions": [{ type: "action", props: { label: "Archive instead", action: "/projects/7/archive" } }] };
    }

    await render({ type: "action-group", props: { translations: { openMenu: "Open menu" } }, children: [first, second] });

    document.body.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]')!.click();
    await flushPromises();
    [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === "Second")!.click();
    await flushPromises();
    button("Archive instead").click();
    await flushPromises();

    const call = spies.visit.mock.calls.at(-1) ?? spies.post.mock.calls.at(-1);

    expect(JSON.stringify(call)).toContain('"_oriel_parents":[{"key":"second","state":{},"arguments":"SEAL-2"}]');
});

// Review round two, R2-5: a fill effect naming an open confirmation found no open modal, and the
// modal host's warning fired, though a confirmation has nothing to fill.
it("counts an open confirmation as an open modal for a fill effect naming it, and a closed one not", async () => {
    const { fillOpenModal } = await import("@/composables/orielParents");
    const node = archive();

    node.slots!["modal-footer-actions"] = [{ type: "action", props: { label: "Archive instead", action: "/projects/7/archive" } }];

    await render(node);

    button("Delete").click();
    await flushPromises();
    button("Archive instead").click();
    await flushPromises();

    expect(fillOpenModal("delete", {})).toBe(true);

    button("Cancel").click();
    await flushPromises();

    expect(fillOpenModal("delete", {})).toBe(false);
});
