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
 * A compound field's empty value at depth is the same empty value it seeds at top level. The
 * form-level seed (repeaterRows / builderRows) and the collection component must agree, because
 * seedFromWire() adopts the form's copy whenever the form holds a non-empty array, the
 * server-expanded case; a hard-coded "" there would make an untouched nested KeyValue submit ""
 * where a top-level one submits {}.
 *
 * These mount the real OrielForm over the wire shapes the server sends, since the repeater suite's
 * stubbed context never exercises the adopt path.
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
     * The other half of the same claim. The test above proves the registry's `fieldDefault`
     * resolver is consulted at depth, but its component never calls `useOrielField()`. This one
     * does: a host-registered namespaced field calling the composable, mounted in a real OrielForm
     * inside a repeater item. The leaf contract at any depth: the value reads from the item's
     * absolute path, a write lands on that path only, and the form's error for that path surfaces.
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

        // WRITE: it lands inside the repeater's own array, where a submit reads it; a flat
        // `people.0.nickname` key beside the array would be the failure.
        await input.setValue("Grace");

        const form = currentForm();
        const rows = form.people as Array<Record<string, unknown>>;
        expect(rows[0]?.nickname).toBe("Grace");
        expect(Object.keys(form)).not.toContain("people.0.nickname");

        // ERROR: an item-keyed message reaches its component, and the submit is what makes that
        // possible: a repeater routes a child's error through the index snapshot a submit takes,
        // so before one no key can belong to any row and `errorFor` correctly answers nothing. An
        // app-authored field inherits that routing whole.
        await wrapper.find("form").trigger("submit");
        form.errors["people.0.nickname"] = "That nickname is taken.";
        await wrapper.vm.$nextTick();
        expect(wrapper.get('[data-slot="acme-nickname-error"]').text()).toBe("That nickname is taken.");
    });
});
