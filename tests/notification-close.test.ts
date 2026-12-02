import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

// The page Inertia replaces on every answer; usePage() hands this one reactive object out.
const page = vi.hoisted(() => ({ value: undefined as unknown as { url: string; props: Record<string, unknown> } }));
const sonner = vi.hoisted(() => {
    const toast = Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn(), dismiss: vi.fn() });

    return { toast };
});

vi.mock("@inertiajs/vue3", () => ({ usePage: () => page.value, router: { reload: vi.fn() } }));
vi.mock("vue-sonner", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), toast: sonner.toast }));

import OrielToaster from "@/components/OrielToaster.vue";
import { OrielModalHost } from "@/index";
import { resetEffectBookkeeping } from "@/lib/effects";
import { inlineEffects, inlineNotifications, pushInlineBag, resetInlineBag } from "@/lib/inlineBag";
import { resetNotificationBookkeeping } from "@/lib/notifications";

enableAutoUnmount(afterEach);

const shown = () => sonner.toast.success.mock.calls.map((call) => (call[1] as { id: string }).id);

function visit(props: Record<string, unknown> = { oriel: {} }): void {
    page.value.props = props;
}

beforeEach(() => {
    page.value = reactive({ url: "/orders", props: { oriel: {} } });
    resetInlineBag();
    resetNotificationBookkeeping();
    resetEffectBookkeeping();
    Object.values(sonner.toast).forEach((spy) => (spy as ReturnType<typeof vi.fn>).mockClear?.());
});

afterEach(() => {
    resetInlineBag();
});

/**
 * Renderer R5-02: a notification delivered inline (a cell edit's, an autosave's) and closed by a
 * later answer's close-notification effect stays closed, and the inline bag is drained once its
 * consumers have taken what it held.
 */
describe("a notification that arrived inline", () => {
    it("is toasted once, and not again on the next visit after a close-notification effect closed it", async () => {
        mount(OrielToaster);
        mount(OrielModalHost);

        pushInlineBag({ notifications: [{ id: "n1", title: "Working on it", status: "success" }] });
        await flushPromises();
        expect(shown()).toEqual(["n1"]);

        pushInlineBag({ effects: [{ id: "e1", type: "close-notification", target: "n1" }] });
        await flushPromises();
        expect(sonner.toast.dismiss).toHaveBeenCalledWith("n1");

        visit();
        await flushPromises();
        pushInlineBag({ notifications: [{ id: "n2", title: "Saved", status: "success" }] });
        await flushPromises();

        expect(shown()).toEqual(["n1", "n2"]);
    });

    it("is drained from the inline bag once shown, as an effect is once consumed", async () => {
        mount(OrielToaster);
        mount(OrielModalHost);

        pushInlineBag({ notifications: [{ id: "n1", title: "Saved", status: "success" }], effects: [{ id: "e1", type: "event", name: "saved" }] });
        await flushPromises();

        expect(shown()).toEqual(["n1"]);
        expect(inlineNotifications().value).toEqual([]);
        expect(inlineEffects().value).toEqual([]);
    });

    it("shows again when the server sends the same notification after the closed one left the page", async () => {
        mount(OrielToaster);
        mount(OrielModalHost);

        visit({ oriel: { notifications: [{ id: "n1", title: "Queued", status: "success" }] } });
        await flushPromises();
        pushInlineBag({ effects: [{ id: "e1", type: "close-notification", target: "n1" }] });
        await flushPromises();

        // Still on the shared prop: stays closed.
        pushInlineBag({ notifications: [{ id: "n2", title: "Saved", status: "success" }] });
        await flushPromises();
        expect(shown()).toEqual(["n1", "n2"]);

        // Gone from every source, then sent again: a real re-send shows.
        visit({ oriel: {} });
        await flushPromises();
        visit({ oriel: { notifications: [{ id: "n1", title: "Queued", status: "success" }] } });
        await flushPromises();

        expect(shown()).toEqual(["n1", "n2", "n1"]);
    });
});
