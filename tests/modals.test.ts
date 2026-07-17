import { shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A plain shared page whose oriel bag the test sets before mounting; the host
// consumes the effects present at mount (its onMounted flush), which is enough
// to exercise consumption, dedupe, and tolerance without Inertia reactivity.
const { oriel } = vi.hoisted(() => ({
    oriel: {
        notifications: [] as unknown[],
        effects: [] as Array<Record<string, unknown>>,
        modals: {} as Record<string, string>,
    },
}));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => ({ props: { oriel } }),
}));

import type { OrielNode } from "../src";
import { OrielModalHost, useOrielModals } from "../src";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

function editNode(label = "Edit"): OrielNode {
    return { type: "action", props: { label, action: "/x" }, children: [{ type: "text-input", props: { name: "n" } }] };
}

const modals = useOrielModals();

beforeEach(() => {
    oriel.effects = [];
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

    it("closes the top modal on a bare close-modal effect", () => {
        modals.open(editNode("Stay"));
        modals.open(editNode("Go"));
        oriel.effects = [{ id: "c1", type: "close-modal" }];
        shallowMount(OrielModalHost);

        expect(modals.stack.value).toHaveLength(1);
        expect(modals.stack.value[0]?.node.props?.label).toBe("Stay");
    });

    it("clears the stack on a close-all-modals effect", () => {
        modals.open(editNode("a"));
        modals.open(editNode("b"));
        oriel.effects = [{ id: "c2", type: "close-all-modals" }];
        shallowMount(OrielModalHost);

        expect(modals.stack.value).toHaveLength(0);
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
});
