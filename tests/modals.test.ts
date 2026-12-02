import { shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A plain shared page whose oriel bag the test sets before mounting; the host
// consumes the effects present at mount (its onMounted flush), which is enough
// to exercise consumption, dedupe, and tolerance without Inertia reactivity.
const { oriel, pageRegions, reload } = vi.hoisted(() => ({
    oriel: {
        notifications: [] as unknown[],
        effects: [] as Array<Record<string, unknown>>,
        modals: {} as Record<string, string>,
    },
    // The page's declared regions, which the refresh effect checks a name against before firing a
    // visit.
    pageRegions: { value: undefined as Record<string, unknown> | undefined },
    reload: vi.fn(),
}));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => ({ props: { oriel, regions: pageRegions.value } }),
    router: { reload },
}));

// The close-notification effect reaches vue-sonner's imperative dismiss. Only that call is mocked;
// the bookkeeping half of closing is real, so the interplay pin asserts the actual signature map.
const vueSonner = vi.hoisted(() => ({ toast: { dismiss: vi.fn() } }));
vi.mock("vue-sonner", () => vueSonner);

import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { resolvePrefillData, resolvePrefillUrl } from "@/composables/orielModals";
import { resetEffectBookkeeping } from "@/lib/effects";
import { forgetClosedNotifications, resetNotificationBookkeeping, shouldShowNotification } from "@/lib/notifications";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

function editNode(label = "Edit"): OrielNode {
    return { type: "action", props: { label, action: "/x" }, children: [{ type: "text-input", props: { name: "n" } }] };
}

const modals = useOrielModals();

beforeEach(() => {
    oriel.effects = [];
    pageRegions.value = undefined;
    // The two bookkeeping records are module-level, so a shared id would leak
    // between tests and silently no-op the second one.
    resetEffectBookkeeping();
    resetNotificationBookkeeping();
    reload.mockReset();
    modals.closeAll();
    spies.warn.mockClear();
});

describe("OrielModalHost effects consumer", () => {
    it("opens a modal from an open-modal effect", () => {
        oriel.effects = [{ id: "e1", type: "open-modal", node: editNode() }];
        shallowMount(OrielModalHost);

        expect(modals.stack.value).toHaveLength(1);
        expect(modals.stack.value[0]?.node.props?.label).toBe("Edit");
    });

    it("processes each effect id once within a flush", () => {
        oriel.effects = [
            { id: "dup", type: "open-modal", node: editNode("First") },
            { id: "dup", type: "open-modal", node: editNode("Second") },
        ];
        shallowMount(OrielModalHost);

        expect(modals.stack.value).toHaveLength(1);
        expect(modals.stack.value[0]?.node.props?.label).toBe("First");
    });

    // A close effect marks the target closing, so its OrielModal plays the exit transition before
    // leaving the stack; the removal is driven by the mounted modal and asserted with fake timers
    // in modal.test.ts. Here the host is shallow-mounted, so only the marking is observable.
    it("marks the top modal closing on a bare close-modal effect", () => {
        modals.open(editNode("Stay"));
        modals.open(editNode("Go"));
        oriel.effects = [{ id: "c1", type: "close-modal" }];
        shallowMount(OrielModalHost);

        expect(modals.stack.value).toHaveLength(2);
        expect(modals.stack.value[1]?.closing).toBe(true);
        expect(modals.stack.value[0]?.closing).toBeFalsy();
    });

    it("marks every modal closing on a close-all-modals effect", () => {
        modals.open(editNode("a"));
        modals.open(editNode("b"));
        oriel.effects = [{ id: "c2", type: "close-all-modals" }];
        shallowMount(OrielModalHost);

        expect(modals.stack.value).toHaveLength(2);
        expect(modals.stack.value.every((m) => m.closing === true)).toBe(true);
    });

    it("warns once and ignores an unknown effect type", () => {
        oriel.effects = [{ id: "u1", type: "teleport-user" }];
        shallowMount(OrielModalHost);

        expect(modals.stack.value).toHaveLength(0);
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("teleport-user");
        spies.warn.mockClear();
    });
});

describe("modal stack", () => {
    it("closes a specific modal by id and returns each id on open", () => {
        const first = modals.open(editNode("a"));
        const second = modals.open(editNode("b"));
        const third = modals.open(editNode("c"));

        expect([first, second, third].every((id) => typeof id === "string")).toBe(true);

        modals.close(second);

        expect(modals.stack.value.map((m) => m.node.props?.label)).toEqual(["a", "c"]);
    });

    it("carries a prefill url for a clicked action and none for a chained one", () => {
        modals.open(editNode("clicked"), "/users/5");
        modals.open(editNode("chained"));

        expect(modals.stack.value[0]?.prefillUrl).toBe("/users/5");
        expect(modals.stack.value[1]?.prefillUrl).toBeUndefined();
    });

    it("nets one modal from an id-scoped close and a flashed open, whichever runs first", () => {
        const stepOne = modals.open(editNode("Step 1"));

        // The response both closes the submitting step (by its own id) and opens
        // the next; the stack settles to the next step regardless of order.
        modals.close(stepOne);
        modals.open(editNode("Step 2"));

        expect(modals.stack.value).toHaveLength(1);
        expect(modals.stack.value[0]?.node.props?.label).toBe("Step 2");

        // Reverse order settles identically because the close targets an id, not
        // the top of the stack.
        modals.closeAll();
        const stepA = modals.open(editNode("Step A"));
        modals.open(editNode("Step B"));
        modals.close(stepA);

        expect(modals.stack.value).toHaveLength(1);
        expect(modals.stack.value[0]?.node.props?.label).toBe("Step B");
    });
});

describe("prefill resolution", () => {
    function modalNode(modal: Record<string, unknown>): OrielNode {
        return { type: "action", props: { label: "Edit", action: "/users/7", modal }, children: [{ type: "text-input", props: { name: "n" } }] };
    }

    it("fetches the action url for the bare prefill marker", () => {
        expect(resolvePrefillUrl(modalNode({ prefill: true }))).toBe("/users/7");
    });

    it("fetches a custom prefill url string", () => {
        expect(resolvePrefillUrl(modalNode({ prefill: "/users/7/edit-data" }))).toBe("/users/7/edit-data");
    });

    it("fetches nothing when prefill is absent (a create modal opens instantly)", () => {
        expect(resolvePrefillUrl(modalNode({}))).toBeUndefined();
        expect(resolvePrefillUrl({ type: "action", props: { label: "New", action: "/users" }, children: [] })).toBeUndefined();
    });

    it("fetches nothing when prefill is explicitly false", () => {
        expect(resolvePrefillUrl(modalNode({ prefill: false }))).toBeUndefined();
    });
});

// The refresh effect reloads one region as a partial visit and never navigates, so it cannot
// disturb a form with unsaved edits elsewhere.
describe("the refresh effect", () => {
    it("reloads only the named region", () => {
        pageRegions.value = { tasks: [] };
        oriel.effects = [{ id: "r1", type: "refresh", region: "tasks" }];

        shallowMount(OrielModalHost);

        expect(reload).toHaveBeenCalledWith({ only: ["regions.tasks"], headers: { "X-Oriel-Background": "1" }, preserveErrors: true, onCancelToken: expect.any(Function), onFinish: expect.any(Function) });
    });

    it("dev-warns and fires no visit for a region the page does not declare", () => {
        // The server throws on a malformed name and the client tolerates an unknown one, because
        // an effect may outlive the page shape that raised it.
        pageRegions.value = { tasks: [] };
        oriel.effects = [{ id: "r2", type: "refresh", region: "ghosts" }];

        shallowMount(OrielModalHost);

        expect(reload).not.toHaveBeenCalled();
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining('unknown region "ghosts"'));
        spies.warn.mockClear();
    });

    it("dev-warns and fires no visit when the page declares no regions at all", () => {
        oriel.effects = [{ id: "r3", type: "refresh", region: "tasks" }];

        shallowMount(OrielModalHost);

        expect(reload).not.toHaveBeenCalled();
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining('unknown region "tasks"'));
        spies.warn.mockClear();
    });

    it("dev-warns and fires no visit for a refresh naming no region", () => {
        pageRegions.value = { tasks: [] };
        oriel.effects = [{ id: "r4", type: "refresh" }];

        shallowMount(OrielModalHost);

        expect(reload).not.toHaveBeenCalled();
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining("names no region"));
        spies.warn.mockClear();
    });

    it("still processes a modal effect beside a refresh, so one switch handles both", () => {
        // The positive control for the three suppressions above, and the reason
        // the refresh case lives in this switch: adding it must not cost the
        // existing effects their handling.
        pageRegions.value = { tasks: [] };
        oriel.effects = [
            { id: "r5", type: "refresh", region: "tasks" },
            { id: "r6", type: "open-modal", node: editNode("Edit") },
        ];

        shallowMount(OrielModalHost);

        expect(reload).toHaveBeenCalledWith({ only: ["regions.tasks"], headers: { "X-Oriel-Background": "1" }, preserveErrors: true, onCancelToken: expect.any(Function), onFinish: expect.any(Function) });
        expect(modals.stack.value).toHaveLength(1);
    });
});

// The window event, the one effect whose job is to leave Oriel, so what is asserted is the DOM
// event a host listener would receive.
describe("the event effect", () => {
    function record(name: string): { calls: CustomEvent[]; stop: () => void } {
        const calls: CustomEvent[] = [];
        const listener = ((event: Event) => calls.push(event as CustomEvent)) as EventListener;

        window.addEventListener(name, listener);

        return { calls, stop: () => window.removeEventListener(name, listener) };
    }

    it("dispatches a window CustomEvent carrying the payload as detail", () => {
        const heard = record("shop:cart-updated");
        oriel.effects = [{ id: "v1", type: "event", name: "shop:cart-updated", payload: { count: 3 } }];

        shallowMount(OrielModalHost);

        expect(heard.calls).toHaveLength(1);
        expect(heard.calls[0]?.detail).toEqual({ count: 3 });
        heard.stop();
    });

    it("dispatches an empty detail for a name-only event", () => {
        // The wire omits `payload` entirely when there is none (canonical form),
        // so the listener must still get an object rather than undefined.
        const heard = record("printed");
        oriel.effects = [{ id: "v2", type: "event", name: "printed" }];

        shallowMount(OrielModalHost);

        expect(heard.calls).toHaveLength(1);
        expect(heard.calls[0]?.detail).toEqual({});
        heard.stop();
    });

    // The idempotence pin. An effect is a flash consumed on arrival, and for this member double
    // consumption is observable: the listener fires twice. Only counting can see it, so this
    // counts.
    it("fires exactly once for a repeated effect id, however many times it appears", () => {
        const heard = record("printed");
        oriel.effects = [
            { id: "same", type: "event", name: "printed" },
            { id: "same", type: "event", name: "printed" },
        ];

        const host = shallowMount(OrielModalHost);
        // A second mount re-reads the same list, which is the resurfaced-prop path
        // a partial reload takes; the seen set is module-level so it holds across
        // hosts exactly as it does across flushes.
        shallowMount(OrielModalHost);
        host.unmount();

        expect(heard.calls).toHaveLength(1);
        heard.stop();
    });

    it("fires twice for two DISTINCT ids of the same event name", () => {
        // The positive control for the pin above: "fired once" is only meaningful
        // if two genuinely different effects still both arrive.
        const heard = record("printed");
        oriel.effects = [
            { id: "one", type: "event", name: "printed" },
            { id: "two", type: "event", name: "printed" },
        ];

        shallowMount(OrielModalHost);

        expect(heard.calls).toHaveLength(2);
        heard.stop();
    });

    it("dev-warns and dispatches nothing for an event effect naming no event", () => {
        oriel.effects = [{ id: "v3", type: "event" }];

        shallowMount(OrielModalHost);

        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining("names no event"));
        spies.warn.mockClear();
    });
});

// Closing a notification by id. The renderer holds the dismissal because Oriel's toaster owns a
// store rather than a window listener, so unlike v5 this cannot be an application of the event
// effect.
describe("the close-notification effect", () => {
    it("dismisses the targeted toast and forgets it", () => {
        const { toast } = vueSonner;
        toast.dismiss.mockClear();

        oriel.effects = [{ id: "n1", type: "close-notification", target: "greeting" }];
        shallowMount(OrielModalHost);

        expect(toast.dismiss).toHaveBeenCalledWith("greeting");
    });

    // The interplay pin. Dismissing is half of closing: the toaster re-reads its sources on every
    // answer, so a closed notification stays closed while a source still carries it (renderer
    // R5-02), and once a list arrives without it an identical re-send shows again.
    it("keeps a closed notification closed while it is still sent, and lets an identical re-send show after it left", () => {
        const signature = JSON.stringify({ id: "greeting", title: "Hello" });

        expect(shouldShowNotification("greeting", signature)).toBe(true);
        // Without the close in between, the identical repeat is correctly skipped.
        expect(shouldShowNotification("greeting", signature)).toBe(false);

        oriel.effects = [{ id: "n2", type: "close-notification", target: "greeting" }];
        shallowMount(OrielModalHost);

        forgetClosedNotifications(new Set(["greeting"]));
        expect(shouldShowNotification("greeting", signature)).toBe(false);

        forgetClosedNotifications(new Set());
        expect(shouldShowNotification("greeting", signature)).toBe(true);
    });

    it("is a silent no-op for an id that is not on screen", () => {
        // v5's own tolerance (Notifications::removeNotification opens with a has($id) guard), and
        // closeModal's: a toast that auto-dismissed first is the ordinary case, so this must not
        // warn.
        oriel.effects = [{ id: "n3", type: "close-notification", target: "long-gone" }];

        expect(() => shallowMount(OrielModalHost)).not.toThrow();
        expect(spies.warn).not.toHaveBeenCalled();
    });

    it("consumes a close-notification exactly once", () => {
        const { toast } = vueSonner;
        toast.dismiss.mockClear();

        oriel.effects = [
            { id: "n4", type: "close-notification", target: "greeting" },
            { id: "n4", type: "close-notification", target: "greeting" },
        ];
        shallowMount(OrielModalHost);

        expect(toast.dismiss).toHaveBeenCalledTimes(1);
    });
});

// Literal prefill data, on the same wire key the url modes use.
describe("literal prefill resolution", () => {
    function modalNode(modal: Record<string, unknown>): OrielNode {
        return { type: "action", props: { label: "Edit", action: "/users/7", modal }, children: [] };
    }

    it("reads the data off the node and fetches nothing", () => {
        const node = modalNode({ prefill: { name: "Ada", role: "admin" } });

        expect(resolvePrefillData(node)).toEqual({ name: "Ada", role: "admin" });
        expect(resolvePrefillUrl(node)).toBeUndefined();
    });

    it("keeps nested data whole, so a repeater's rows survive the seam", () => {
        const node = modalNode({ prefill: { lines: [{ kind: "hours" }, { kind: "fixed" }] } });

        expect(resolvePrefillData(node)).toEqual({ lines: [{ kind: "hours" }, { kind: "fixed" }] });
    });

    it("answers for exactly one mode, so the two can never both apply", () => {
        // One wire key, three readings, discriminated by type. This is what makes
        // "a literal beside a url" not a state the client has to arbitrate.
        const url = modalNode({ prefill: "/users/7/data" });
        const marker = modalNode({ prefill: true });

        expect(resolvePrefillData(url)).toBeUndefined();
        expect(resolvePrefillData(marker)).toBeUndefined();
        expect(resolvePrefillUrl(url)).toBe("/users/7/data");
        expect(resolvePrefillUrl(marker)).toBe("/users/7");
    });

    it("treats an array as no data, a payload being a keyed bag rather than a list", () => {
        expect(resolvePrefillData(modalNode({ prefill: ["a", "b"] }))).toBeUndefined();
        expect(resolvePrefillData(modalNode({}))).toBeUndefined();
        expect(resolvePrefillData(modalNode({ prefill: false }))).toBeUndefined();
    });
});
