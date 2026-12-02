import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A halt() from before() or the closure of a confirming action keeps its confirmation open, as v5's
// callMountedAction() returns on Halt without unmounting the action (core ADR-0170 amendment). The
// server says so with `oriel.halted`, a flash on the page the visit answers with.
const visit = vi.fn();

vi.mock("@inertiajs/vue3", () => ({ router: { visit: (...args: unknown[]) => visit(...args) } }));

import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import type { OrielNode } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

const HALTED: { props: Record<string, unknown> } = { props: { errors: {}, oriel: { halted: true } } };
const DONE: { props: Record<string, unknown> } = { props: { errors: {}, oriel: {} } };

beforeEach(() => visit.mockReset());

afterEach(() => {
    document.body.querySelectorAll('[data-slot^="dropdown-menu"], [data-slot^="alert-dialog"]').forEach((node) => node.remove());
});

const confirming = { label: "Submit", action: "/_oriel/call/submit", confirm: true, modal: { heading: "Submit it?" } };

function dialog(): Element | null {
    return document.body.querySelector('[data-slot="alert-dialog-content"]');
}

/** Confirms the open dialog, then answers the visit it fired with the given page. */
async function confirmAndAnswer(page: typeof HALTED): Promise<Record<string, unknown>> {
    (document.body.querySelector('[data-slot="alert-dialog-action"]') as HTMLElement).click();
    await flushPromises();

    expect(visit).toHaveBeenCalledOnce();
    const options = visit.mock.calls[0]?.[1] as { preserveState?: unknown; onSuccess?: (page: unknown) => void; onFinish?: () => void };

    options.onSuccess?.(page);
    options.onFinish?.();
    await flushPromises();

    return options as Record<string, unknown>;
}

function preserves(options: Record<string, unknown>, page: unknown): boolean {
    const option = options.preserveState;

    return typeof option === "function" ? (option as (page: unknown) => boolean)(page) : option === true;
}

describe("a halt inside a confirmation", () => {
    it("reopens a button's confirmation on the halt's answer and keeps the page's state for it", async () => {
        const wrapper = mount(OrielAction, { props: { node: { type: "action", props: confirming } }, attachTo: document.body });

        await wrapper.get("button").trigger("click");
        await flushPromises();

        const options = await confirmAndAnswer(HALTED);

        expect(dialog()).not.toBeNull();
        expect(preserves(options, HALTED)).toBe(true);
        expect(preserves(options, DONE)).toBe(false);
    });

    it("leaves a button's confirmation closed when the call completes", async () => {
        const wrapper = mount(OrielAction, { props: { node: { type: "action", props: confirming } }, attachTo: document.body });

        await wrapper.get("button").trigger("click");
        await flushPromises();
        await confirmAndAnswer(DONE);

        expect(dialog()).toBeNull();
    });

    it("reopens a group item's confirmation on the halt's answer", async () => {
        const node: OrielNode = { type: "action-group", props: { translations: { openMenu: "Open menu" } }, children: [{ type: "action", props: confirming }] };
        const wrapper = mount(OrielActionGroup, { props: { node }, attachTo: document.body });

        await wrapper.get("button").trigger("click");
        await flushPromises();
        (Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')).find((item) => item.textContent?.trim() === "Submit") as HTMLElement).click();
        await flushPromises();

        await confirmAndAnswer(HALTED);

        expect(dialog()).not.toBeNull();
        expect(document.body.querySelector('[data-slot="alert-dialog-title"]')?.textContent).toContain("Submit it?");
    });

    it("reopens a bulk action's confirmation on the halt's answer and skips the deselect a completion asks", async () => {
        const { default: OrielBulkAction } = await import("@/components/table/OrielBulkAction.vue");
        const completed = vi.fn();

        mount(OrielBulkAction, {
            props: { node: { type: "bulk-action", props: { ...confirming, deselectRecordsAfterCompletion: true } }, payload: () => ({ mode: "explicit", records: ["7"] }) as never, count: 1, onCompleted: completed },
            attachTo: document.body,
        });
        await flushPromises();

        (Array.from(document.body.querySelectorAll<HTMLElement>("button")).find((button) => button.textContent?.trim() === "Submit") as HTMLElement).click();
        await flushPromises();

        await confirmAndAnswer(HALTED);

        expect(dialog()).not.toBeNull();
        expect(completed).not.toHaveBeenCalled();
    });

    it("reopens a bulk menu item's confirmation on the halt's answer and skips the deselect a completion asks", async () => {
        const { default: OrielTableBulkActionsMenu } = await import("@/components/table/OrielTableBulkActionsMenu.vue");
        const completed = vi.fn();

        const wrapper = mount(OrielTableBulkActionsMenu, {
            props: {
                nodes: [{ type: "bulk-action", props: { ...confirming, deselectRecordsAfterCompletion: true } }],
                payload: () => ({ mode: "explicit", records: ["7"] }) as never,
                count: 1,
                label: "Bulk actions",
                onCompleted: completed,
            },
            attachTo: document.body,
        });

        await wrapper.get('[data-slot="table-bulk-actions"]').trigger("click");
        await flushPromises();
        (Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')).find((item) => item.textContent?.trim() === "Submit") as HTMLElement).click();
        await flushPromises();

        await confirmAndAnswer(HALTED);

        expect(dialog()).not.toBeNull();
        expect(document.body.querySelector('[data-slot="alert-dialog-title"]')?.textContent).toContain("Submit it?");
        expect(completed).not.toHaveBeenCalled();
    });
});
