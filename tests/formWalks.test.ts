import { describe, expect, it } from "vitest";
import { collectPlaceableNames, collectFieldNames as collectStepFieldNames } from "@/composables/orielConcealedErrors";
import { collectFieldData, type FieldValue } from "@/lib/formSeed";
import { arrivedContainers, collectFieldNames, collectLiveModifiers, collectSaveTriggers, collectWithheldKeys } from "@/lib/formScan";
import type { OrielNode } from "@/protocol";
import { createDefaultRegistry } from "@/registry";

/**
 * Where a form's own fields end (formChildren): an action's modal and a select's option modals
 * post to their own routes, so every walk over a form's nodes stops there, as core's walks do.
 * Each walk is read against the same tree, once with the contents beneath an action and once
 * beneath a plain section, the positive control that the walk finds them when they ARE the form's.
 */

const registry = createDefaultRegistry();

const inner: OrielNode[] = [
    { type: "section", key: "details", props: { withheld: "visible" } },
    { type: "section", key: "arrived", children: [{ type: "text-input", props: { name: "reason", default: "" } }] },
    { type: "text-input", props: { name: "note", default: "", live: true, savesOnChange: true } },
];

const treeUnder = (holder: OrielNode): OrielNode => ({
    type: "form",
    children: [{ type: "text-input", props: { name: "own", default: "" } }, { ...holder, children: inner }],
});

const underAction = treeUnder({ type: "action", key: "audit", props: { label: "Audit", action: "/audit" } });
const underSection = treeUnder({ type: "section", key: "wrapper" });
const underSelectModal = treeUnder({ type: "action", key: "create", props: { createOption: {} } });

describe("every walk over a form's nodes", () => {
    it("reads the fields beneath a section, the positive control", () => {
        expect([...collectFieldNames(underSection, registry)].sort()).toEqual(["note", "own", "reason"]);
        expect([...collectWithheldKeys(underSection)].sort()).toEqual(["details"]);
        expect([...collectLiveModifiers(underSection).keys()]).toEqual(["note"]);
        expect([...collectSaveTriggers(underSection).keys()]).toEqual(["note"]);
        expect([...arrivedContainers(underSection, registry).keys()].sort()).toEqual(["arrived", "wrapper"]);
        expect(collectStepFieldNames(underSection.children ?? [], registry).sort()).toEqual(["note", "own", "reason"]);
        expect(collectPlaceableNames(underSection.children ?? [], registry).sort()).toEqual(["note", "own", "reason"]);
    });

    // The boundary node is itself a keyed container with no fields of its own; what is beneath it is
    // the other form's.
    it.each([["an action", underAction, "audit"], ["a select's option modal", underSelectModal, "create"]])("stops at %s", (_name, tree, boundaryKey) => {
        expect([...collectFieldNames(tree, registry)]).toEqual(["own"]);
        expect([...collectWithheldKeys(tree)]).toEqual([]);
        expect([...collectLiveModifiers(tree).keys()]).toEqual([]);
        expect([...collectSaveTriggers(tree).keys()]).toEqual([]);
        expect([...arrivedContainers(tree, registry).keys()]).toEqual([boundaryKey]);
        expect(collectStepFieldNames(tree.children ?? [], registry)).toEqual(["own"]);
        expect(collectPlaceableNames(tree.children ?? [], registry)).toEqual(["own"]);
    });
});

/**
 * D16: a field placed in another field's slot (a Select in a TextInput's belowErrorMessage) is real
 * form state, as in v5. The option modals' slots on a select that has them stay the other form's,
 * so a select carrying both is the sharp case: its option slot is a boundary and its error message
 * slot is not.
 */
const slotted: OrielNode = {
    type: "form",
    children: [
        {
            type: "text-input",
            props: { name: "own", default: "" },
            slots: {
                "below-error-message": [
                    { type: "section", key: "slotted", children: [{ type: "text-input", props: { name: "extra", default: "", live: true, savesOnChange: true } }] },
                ],
            },
        },
        {
            type: "select",
            props: { name: "team", options: [], createOption: { url: "/t", label: "Create", heading: "New" } },
            slots: {
                "create-option": [{ type: "text-input", props: { name: "modal_name", default: "", live: true, savesOnChange: true } }],
                "above-error-message": [
                    { type: "section", key: "held", props: { withheld: "visible" } },
                    { type: "text-input", props: { name: "tail", default: "", live: true, savesOnChange: true, liveOnBlur: true, savesOnBlur: true } },
                ],
            },
        },
    ],
};

describe("every walk over a form's nodes, with a field in another field's slot", () => {
    it("seeds and posts it, and the option modal's own field stays out", () => {
        expect([...collectFieldNames(slotted, registry)].sort()).toEqual(["extra", "own", "tail", "team"]);
    });

    it("leaves the edit option modal's own field out too", () => {
        const tree: OrielNode = {
            type: "form",
            children: [{
                type: "select",
                props: { name: "team", options: [] },
                slots: { "edit-option": [{ type: "text-input", props: { name: "edit_name", default: "" } }] },
            }],
        };

        expect([...collectFieldNames(tree, registry)]).toEqual(["team"]);
    });

    it("sees its live modifier", () => {
        expect([...collectLiveModifiers(slotted).keys()].sort()).toEqual(["extra", "tail"]);
    });

    it("finds its save trigger", () => {
        expect([...collectSaveTriggers(slotted)].sort()).toEqual([["extra", { onBlur: false }], ["tail", { onBlur: true }]]);
    });

    it("finds a withheld container there", () => {
        expect([...collectWithheldKeys(slotted)]).toEqual(["held"]);
    });

    it("reads the containers that arrived in it, and not the option modal's", () => {
        const tree: OrielNode = {
            type: "form",
            children: [{
                type: "select",
                props: { name: "team", options: [], createOption: { url: "/t", label: "Create", heading: "New" } },
                slots: {
                    "create-option": [{ type: "section", key: "modal", children: [{ type: "text-input", props: { name: "modal_name", default: "" } }] }],
                    "below-error-message": [{ type: "section", key: "tailBox", children: [{ type: "text-input", props: { name: "tail", default: "" } }] }],
                },
            }],
        };

        expect(arrivedContainers(slotted, registry).get("slotted")).toEqual(["extra"]);
        expect([...arrivedContainers(tree, registry)]).toEqual([["tailBox", ["tail"]]]);
    });

    it("matches its error against the region that holds it", () => {
        expect(collectStepFieldNames(slotted.children ?? [], registry).sort()).toEqual(["extra", "own", "tail", "team"]);
    });

    it("places its error on it", () => {
        expect(collectPlaceableNames(slotted.children ?? [], registry).sort()).toEqual(["extra", "own", "tail", "team"]);
    });
});

/**
 * D16: a repeater's or builder's own error message slots are form state of the enclosing form, as
 * core's stateSlotComponents() reads them, while its item template and item actions stay its own:
 * their qualified names are answered by the field's own key.
 */
describe.each(["repeater", "builder"] as const)("a %s's own slots", (type) => {
    const itemType = `${type}-item`;
    const owner: OrielNode = {
        type: "form",
        children: [
            {
                type,
                props: { name: "items" },
                slots: {
                    template: [{ type: itemType, children: [{ type: "text-input", props: { name: "items.*.title", default: "" } }] }],
                    "item-actions": [{ type: "text-input", props: { name: "in_actions", default: "" } }],
                    "below-error-message": [{ type: "section", key: "tail", children: [{ type: "text-input", props: { name: "tail", default: "" } }] }],
                    "above-error-message": [{ type: "text-input", props: { name: "head", default: "" } }],
                },
                children: [{ type: itemType, props: type === "builder" ? { type: "line" } : {}, children: [{ type: "text-input", props: { name: "items.0.title", default: "A" } }] }],
            },
        ],
    };

    it("seeds a field in its error message slots as outer state, and nothing of the template or the item actions", () => {
        const into: Record<string, unknown> = {};

        collectFieldData(owner, registry, into as Record<string, FieldValue>);

        expect(Object.keys(into).sort()).toEqual(["head", "items", "tail"]);
    });

    it("places an error on a field in its error message slots, and on nothing of the template or the item actions", () => {
        expect(collectPlaceableNames(owner.children ?? [], registry).sort()).toEqual(["head", "items", "tail"]);
    });

    it("seeds a field in no slot but the template as the item's own, the positive control", () => {
        const bare: OrielNode = { type: "form", children: [{ ...owner.children![0]!, slots: { template: owner.children![0]!.slots!.template! } }] };
        const into: Record<string, FieldValue> = {};

        collectFieldData(bare, registry, into);

        expect(Object.keys(into)).toEqual(["items"]);
        expect(collectPlaceableNames(bare.children ?? [], registry)).toEqual(["items"]);
    });
});
