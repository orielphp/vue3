import { describe, expect, it } from "vitest";
import { collectLiveModifiers, collectSaveTriggers } from "@/lib/formScan";
import { collectFieldData, type FieldValue } from "@/lib/formSeed";
import { collectFieldNames, collectPlaceableNames } from "@/composables/orielConcealedErrors";
import type { OrielNode } from "@/protocol";
import { createDefaultRegistry } from "@/registry";

/*
 * Where a form's own fields end. A select's option modals and an action's modal post to their own
 * routes, so a field inside one is in none of the outer form's maps (core's seed, validation and
 * reactive walks stop at an action, and read an option form's slots as another request's).
 */

const modalField = (extra: Record<string, unknown> = {}): OrielNode => ({
    type: "text-input",
    props: { name: "name", live: true, savesOnChange: true, ...extra },
});

const registry = createDefaultRegistry();

const outer: OrielNode = { type: "text-input", props: { name: "name" } };
const control: OrielNode = { type: "text-input", props: { name: "title", live: true, savesOnChange: true } };

const selectWith = (chrome: Record<string, unknown>, slot: string): OrielNode => ({
    type: "select",
    props: { name: "team_id", options: [], ...chrome },
    slots: { [slot]: [modalField()] },
});

const trees: Record<string, OrielNode> = {
    "edit-option only": selectWith({ editOption: { url: "/t/{key}", label: "Edit", heading: "Rename" } }, "edit-option"),
    "create-option only": selectWith({ createOption: { url: "/t", label: "Create", heading: "New" } }, "create-option"),
    "action modal": { type: "action", props: { label: "Edit", action: "/x", modal: { heading: "Edit" } }, children: [modalField()] },
};

describe.each(Object.entries(trees))("a field inside %s", (_label, tree) => {
    const form: OrielNode = { type: "form", children: [tree, outer, control] };

    it("is not seeded into the outer form's values", () => {
        const data: Record<string, FieldValue> = {};
        collectFieldData({ type: "form", children: [tree, control] }, registry, data);

        expect(Object.keys(data)).not.toContain("name");
        expect(Object.keys(data)).toContain("title");
    });

    it("joins no other map of the outer form", () => {
        // The outer fields are the positive control: the walks still reach them, and the modal's own
        // `name` (live, saving) adds nothing beside the outer plain `name`.
        expect([...collectLiveModifiers(form).keys()]).toEqual(["title"]);
        expect([...collectSaveTriggers(form).keys()]).toEqual(["title"]);
        expect(collectFieldNames([form], registry).filter((name) => name === "name")).toEqual(["name"]);
        expect(collectPlaceableNames(form.children ?? [], registry).filter((name) => name === "name")).toEqual(["name"]);
    });
});
