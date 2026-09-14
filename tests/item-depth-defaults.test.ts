import { mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
    };
});

import { createDefaultRegistry, OrielNodeRenderer, OrielRenderer, useOrielField } from "@/index";
import type { OrielEnvelope, OrielNode } from "@/protocol";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

/**
 * ADR-0063 V1: a compound field's empty value at DEPTH is the same empty value
 * it seeds at top level.
 *
 * The defect these pins hold shut: the form-level seed (repeaterRows /
 * builderRows) resolved a default-less item field to a hard-coded "", while the
 * collection component resolved it per type — and seedFromWire() ADOPTS the
 * form's copy whenever the form already holds a non-empty array, which is
 * exactly the server-expanded case (an edit page, or defaultItems() on a create
 * page). So an untouched KeyValue inside an item submitted "" where a top-level
 * one submits {}, and the array rule rejected a blank row the reader never
 * touched. The renderer was correct in ISOLATION at two layers because nothing
 * isolated this seam: the repeater suite stubs the form context with empty
 * state (adopt never fires), and the old rowFromNodes pin passed the registry
 * resolver as the fallback where production passed () => "".
 *
 * These mount the REAL OrielForm over the wire shapes the server actually
 * sends, so the seam under test is the one that shipped broken.
 */

function repeaterItem(index: string): OrielNode {
    return {
        type: "repeater-item",
        children: [
            { type: "text-input", props: { name: `checklist_items.${index}.label`, label: "Step" } },
            { type: "key-value", props: { name: `checklist_items.${index}.meta`, label: "Notes" } },
            { type: "tags-input", props: { name: `checklist_items.${index}.tags`, label: "Tags" } },
        ],
    };
}

const FORM_WITH_REPEATER: OrielNode = {
    type: "form",
    props: { action: "/projects", submitLabel: "Save" },
    children: [
        {
            type: "repeater",
            props: { name: "checklist_items", label: "Steps" },
            children: [repeaterItem("0")],
            slots: { template: [repeaterItem("*")] },
        },
    ],
};

function quoteBlock(index: string): OrielNode {
    return {
        type: "builder-item",
        props: { blockType: "quote", label: "Quote" },
        children: [
            { type: "textarea", props: { name: `content.${index}.data.quote`, label: "Quote" } },
            { type: "tags-input", props: { name: `content.${index}.data.sources`, label: "Sources" } },
            { type: "key-value", props: { name: `content.${index}.data.meta`, label: "Attribution" } },
        ],
    };
}

const FORM_WITH_BUILDER: OrielNode = {
    type: "form",
    props: { action: "/pages", submitLabel: "Save" },
    children: [
        {
            type: "builder",
            props: { name: "content", label: "Blocks" },
            children: [quoteBlock("0")],
            slots: { template: [quoteBlock("*")] },
        },
    ],
};

function currentForm(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

beforeEach(() => {
    hoisted.forms.length = 0;
});

describe("compound field empty values inside a server-expanded item (ADR-0063 V1)", () => {
    it("seeds a default-less key-value at depth as {} and a tags-input as [], with the scalar sibling still \"\"", () => {
        mount(OrielNodeRenderer, { props: { node: FORM_WITH_REPEATER } });

        const rows = currentForm().checklist_items as Array<Record<string, unknown>>;

        expect(rows).toHaveLength(1);
        // The positive control: "" IS the correct empty for a scalar field, so
        // the type-blind fallback was invisible on every existing demo.
        expect(rows[0]?.label).toBe("");
        expect(rows[0]?.meta).toEqual({});
        expect(rows[0]?.tags).toEqual([]);
    });

    it("seeds a builder block's default-less compound fields per type, one segment deeper", () => {
        mount(OrielNodeRenderer, { props: { node: FORM_WITH_BUILDER } });

        const rows = currentForm().content as Array<Record<string, unknown>>;
        const data = rows[0]?.data as Record<string, unknown>;

        expect(rows[0]?.type).toBe("quote");
        expect(data.quote).toBe("");
        expect(data.sources).toEqual([]);
        expect(data.meta).toEqual({});
    });

    it("resolves an item child's default through the ACTIVE registry, so a host field type seeds at depth too", () => {
        const RatingField = defineComponent({
            props: { name: { type: String, default: undefined } },
            setup: () => () => h("div"),
        });

        const registry = createDefaultRegistry({
            "acme:rating": { component: RatingField, fieldDefault: () => 3 },
        });

        const node: OrielNode = {
            type: "form",
            props: { action: "/x", submitLabel: "Save" },
            children: [
                {
                    type: "repeater",
                    props: { name: "items", label: "Items" },
                    children: [
                        {
                            type: "repeater-item",
                            children: [{ type: "acme:rating", props: { name: "items.0.rating", label: "Rating" } }],
                        },
                    ],
                    slots: {
                        template: [
                            {
                                type: "repeater-item",
                                children: [{ type: "acme:rating", props: { name: "items.*.rating", label: "Rating" } }],
                            },
                        ],
                    },
                },
            ],
        };

        const envelope: OrielEnvelope = { protocol: 1, schema: node };
        mount(OrielRenderer, { props: { envelope, registry } });

        const rows = currentForm().items as Array<Record<string, unknown>>;

        expect(rows[0]?.rating).toBe(3);
    });

    /**
     * ADR-0079: the OTHER half of the same claim, and it was missing.
     *
     * The test above proves the registry's `fieldDefault` resolver is consulted
     * at depth — real, and the thing ADR-0077's falsifier item named. It does
     * NOT prove anything about `useOrielField()`, because the component it
     * mounts is a stub that never calls it. The record that cited this file for
     * "useOrielField is depth-tested" was reading one claim off the other.
     *
     * This is that test. A host-registered NAMESPACED field whose component
     * actually calls the exported composable, resolved through the registry,
     * mounted inside a real OrielForm, nested inside a repeater item. The
     * assertions are the three the leaf contract owes at any depth: the value
     * READS from the item's absolute path, a WRITE lands on that same path and
     * nowhere else, and the ERROR the form holds for that path surfaces.
     */
    it("binds a host-registered field through useOrielField at depth, not only its default", async () => {
        const NicknameField = defineComponent({
            props: { name: { type: String, default: undefined } },
            setup(props) {
                const { model, error } = useOrielField<string>(() => props.name, "");

                return () =>
                    h("div", [
                        h("input", {
                            "data-slot": "acme-nickname",
                            value: model.value,
                            onInput: (event: Event) => {
                                model.value = (event.target as HTMLInputElement).value;
                            },
                        }),
                        h("p", { "data-slot": "acme-nickname-error" }, error.value ?? ""),
                    ]);
            },
        });

        const registry = createDefaultRegistry({
            "acme:nickname": {
                component: NicknameField,
                fieldDefault: (node) => (node.props?.default as string | undefined) ?? "",
            },
        });

        const node: OrielNode = {
            type: "form",
            props: { action: "/x", submitLabel: "Save" },
            children: [
                {
                    type: "repeater",
                    props: { name: "people", label: "People" },
                    children: [
                        {
                            type: "repeater-item",
                            children: [
                                { type: "acme:nickname", props: { name: "people.0.nickname", default: "Ada", label: "Nickname" } },
                            ],
                        },
                    ],
                    slots: {
                        template: [
                            {
                                type: "repeater-item",
                                children: [
                                    { type: "acme:nickname", props: { name: "people.*.nickname", label: "Nickname" } },
                                ],
                            },
                        ],
                    },
                },
            ],
        };

        const envelope: OrielEnvelope = { protocol: 1, schema: node };
        const wrapper = mount(OrielRenderer, { props: { envelope, registry } });

        // READ: the composable resolved the item's absolute path, not the
        // template's wildcard and not a top-level `nickname`.
        const input = wrapper.get('[data-slot="acme-nickname"]');
        expect((input.element as HTMLInputElement).value).toBe("Ada");

        // WRITE: it lands inside the repeater's own array, which is where a
        // submit reads it from. A flat `people.0.nickname` key beside the array
        // would be the ADR-0043 failure this asserts against.
        await input.setValue("Grace");

        const form = currentForm();
        const rows = form.people as Array<Record<string, unknown>>;
        expect(rows[0]?.nickname).toBe("Grace");
        expect(Object.keys(form)).not.toContain("people.0.nickname");

        // ERROR: an item-keyed message reaches the component that owns it —
        // and the SUBMIT is what makes that possible, not ceremony. A repeater
        // routes a child's error through the index snapshot a submit takes
        // (ADR-0067 identity-beside-index), so before one has happened no key
        // in the bag can belong to any row and `errorFor` correctly answers
        // nothing. An app-authored field inherits that routing whole.
        await wrapper.find("form").trigger("submit");
        form.errors["people.0.nickname"] = "That nickname is taken.";
        await wrapper.vm.$nextTick();
        expect(wrapper.get('[data-slot="acme-nickname-error"]').text()).toBe("That nickname is taken.");
    });
});
