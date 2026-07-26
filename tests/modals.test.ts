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
    // The page's declared regions (ADR-0039), which the refresh effect checks a
    // name against before firing a visit.
    pageRegions: { value: undefined as Record<string, unknown> | undefined },
    reload: vi.fn(),
}));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => ({ props: { oriel, regions: pageRegions.value } }),
    router: { reload },
}));

import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { resolvePrefillUrl } from "@/composables/orielModals";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

function editNode(label = "Edit"): OrielNode {
    return { type: "action", props: { label, action: "/x" }, children: [{ type: "text-input", props: { name: "n" } }] };
}

const modals = useOrielModals();

beforeEach(() => {
    oriel.effects = [];
    pageRegions.value = undefined;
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

    // A close effect now marks the target closing so its OrielModal plays the
    // exit transition before leaving the stack (ADR-0018 unified close amendment); the actual
    // removal is driven by the mounted modal and asserted with fake timers in
    // modal.test.ts. Here the host is shallow-mounted, so only the marking is
    // observable.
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

// ADR-0039 R5: the refresh effect, deferred twice before this record. It reloads
// one region as a partial visit and never navigates, so it cannot disturb a form
// with unsaved edits elsewhere on the page.
describe("the refresh effect", () => {
    it("reloads only the named region", () => {
        pageRegions.value = { tasks: [] };
        oriel.effects = [{ id: "r1", type: "refresh", region: "tasks" }];

        shallowMount(OrielModalHost);

        expect(reload).toHaveBeenCalledWith({ only: ["regions.tasks"] });
    });

    it("dev-warns and fires no visit for a region the page does not declare", () => {
        // The elected posture (R5b): the server throws on a malformed name, the
        // client tolerates an unknown one, because an effect may legitimately
        // outlive the page shape that raised it.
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

        expect(reload).toHaveBeenCalledWith({ only: ["regions.tasks"] });
        expect(modals.stack.value).toHaveLength(1);
    });
});
