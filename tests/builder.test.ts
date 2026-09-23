import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { orielFormKey, type OrielFormContext } from "@/composables/orielForm";
import { precognitionPatterns } from "@/lib/itemFields";
import type { OrielNode } from "@/protocol";

/**
 * ADR-0043 B1, the Builder adapter: a Repeater whose items are TYPED blocks.
 * All the machinery (submit snapshot, N2 routing, the amendment 2 bag drop) is
 * shared with the repeater through useItemCollection and is pinned there
 * (tests/repeater.test.ts). What is unique to the builder is covered here: the
 * `{type, data}` row shape, the per-block-type template picker, and BD5
 * tolerance for a stored type the schema no longer declares.
 */

type BlockRow = { type: "heading"; text?: string } | { type: "paragraph"; body?: string };

function headingItem(index: string, defaults: { text?: string } = {}): OrielNode {
    return {
        type: "builder-item",
        props: { blockType: "heading", label: "Heading" },
        children: [
            {
                type: "text-input",
                props: {
                    name: `content.${index}.data.text`,
                    label: "Text",
                    ...(defaults.text !== undefined ? { default: defaults.text } : {}),
                },
            },
        ],
    };
}

function paragraphItem(index: string, defaults: { body?: string } = {}): OrielNode {
    return {
        type: "builder-item",
        props: { blockType: "paragraph", label: "Paragraph" },
        children: [
            {
                type: "textarea",
                props: {
                    name: `content.${index}.data.body`,
                    label: "Body",
                    ...(defaults.body !== undefined ? { default: defaults.body } : {}),
                },
            },
        ],
    };
}

function blockItem(index: string, row: BlockRow): OrielNode {
    return row.type === "heading" ? headingItem(index, { text: row.text }) : paragraphItem(index, { body: row.body });
}

/** A stored block of a type this schema no longer declares (BD5). */
function unknownItem(blockType: string, itemData: Record<string, unknown>): OrielNode {
    return { type: "builder-item", props: { blockType, unknown: true, itemData } };
}

function builderNode(rows: BlockRow[] = [{ type: "heading" }], props: Record<string, unknown> = {}): OrielNode {
    return {
        type: "builder",
        props: {
            name: "content",
            label: "Page content",
            addActionLabel: "Add block",
            translations: {
                remove: "Remove block :position",
                add_first: "No blocks yet.",
                item_position: "Block :position",
                removed_item: "Block :position was removed after it failed validation.",
                picker_label: "Choose a block type",
                unknown_block: "This block type (:type) is no longer available, and its content is kept as it was saved.",
            },
            ...props,
        },
        children: rows.map((row, index) => blockItem(String(index), row)),
        slots: { template: [headingItem("*"), paragraphItem("*")] },
    };
}

interface StubForm extends OrielFormContext {
    state: Record<string, unknown>;
    errors: Record<string, string>;
    submit: () => void;
    clearedKeys: string[][];
}

/**
 * The same stub the repeater suite proved out: flat state by key, reactive
 * errors so a computed reading them invalidates on an in-place change, and
 * before-submit callbacks that run on submit() so a snapshot only happens when
 * a test actually calls it. `clearedKeys` additionally records every
 * clearErrors() call, which section C needs to assert directly rather than
 * only inferring it from the bag's contents afterwards.
 */
function stubForm(): StubForm {
    const state: Record<string, unknown> = {};
    const errors = reactive<Record<string, string>>({});
    const beforeSubmit: Array<() => void> = [];
    const clearedKeys: string[][] = [];

    return {
        state,
        errors,
        clearedKeys,
        submit: () => beforeSubmit.forEach((callback) => callback()),
        value: (name) => state[name],
        setValue: (name, value) => {
            state[name] = value;
        },
        errorFor: (name) => errors[name],
        errorsFor: (name) => {
            const result: string[] = [];

            if (errors[name] !== undefined) {
                result.push(errors[name]);
            }

            for (const [key, message] of Object.entries(errors)) {
                if (key.startsWith(`${name}.`)) {
                    result.push(message);
                }
            }

            return result;
        },
        errorKeysFor: (name) => {
            const result: string[] = [];

            if (errors[name] !== undefined) {
                result.push(name);
            }

            for (const key of Object.keys(errors)) {
                if (key.startsWith(`${name}.`)) {
                    result.push(key);
                }
            }

            return result;
        },
        clearErrors: (keys) => {
            clearedKeys.push([...keys]);

            for (const key of keys) {
                delete errors[key];
            }
        },
        validate: () => undefined,
        validateOnly: () => undefined,
        onBeforeSubmit: (callback) => beforeSubmit.push(callback),
    };
}

function mountBuilder(node: OrielNode = builderNode(), form = stubForm(), options: { attachTo?: Element } = {}) {
    return {
        form,
        wrapper: mount(OrielNodeRenderer, {
            props: { node },
            attachTo: options.attachTo,
            global: { provide: { [orielFormKey as symbol]: form } },
        }),
    };
}

const items = (wrapper: ReturnType<typeof mountBuilder>["wrapper"]) =>
    wrapper.findAll('[data-slot="oriel-builder-item"]');

/** Every invalid marker inside one item, matching the repeater suite's markersOf. */
const markersOf = (wrapper: ReturnType<typeof mountBuilder>["wrapper"], position: number) => {
    const item = items(wrapper)[position]!;

    return {
        fields: item.findAll('[data-slot="field"]').map((field) => field.attributes("data-invalid")),
        controls: item.findAll("input, textarea").map((control) => control.attributes("aria-invalid")),
    };
};

/** The errors drawn on the FIELD rather than on one of its blocks. */
const fieldErrors = (wrapper: ReturnType<typeof mountBuilder>["wrapper"]) =>
    wrapper
        .findAll('[data-slot="field-error"]')
        .filter((error) => error.element.closest('[data-slot="oriel-builder-item"]') === null)
        .map((error) => error.text());

async function openPicker(wrapper: ReturnType<typeof mountBuilder>["wrapper"]): Promise<void> {
    await wrapper.find('[data-slot="oriel-builder-add"]').trigger("click");
    await flushPromises();
}

function pickerItems(): HTMLElement[] {
    return Array.from(document.body.querySelectorAll('[data-slot="dropdown-menu-item"]'));
}

function pickerItem(label: string): HTMLElement {
    const found = pickerItems().find((item) => item.textContent?.trim() === label);

    if (found === undefined) {
        throw new Error(`No picker entry labelled "${label}". Found: ${pickerItems().map((i) => i.textContent?.trim()).join(", ")}`);
    }

    return found;
}

describe("the payload the form submits", () => {
    it("holds ONE key carrying an ordered array of {type, data}, painted order, own fields under data", () => {
        const { form } = mountBuilder(builderNode([{ type: "heading", text: "Welcome" }, { type: "paragraph", body: "Body copy" }]));

        expect(Object.keys(form.state)).toEqual(["content"]);
        expect(form.state.content).toEqual([
            { type: "heading", data: { text: "Welcome" } },
            { type: "paragraph", data: { body: "Body copy" } },
        ]);
    });

    it("appends {type, data: blank} for the chosen type when a block is added", async () => {
        const { form, wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }]), stubForm(), {
            attachTo: document.body,
        });

        await openPicker(wrapper);
        pickerItem("Paragraph").click();
        await flushPromises();

        expect(items(wrapper)).toHaveLength(2);
        expect(form.state.content).toEqual([
            { type: "heading", data: { text: "A" } },
            { type: "paragraph", data: { body: "" } },
        ]);

        wrapper.unmount();
    });

    it("moves whole {type, data} entries on reorder, so a type never separates from its data", async () => {
        const { form, wrapper } = mountBuilder(builderNode(
            [{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }],
            { reorderable: true },
        ));

        await items(wrapper)[1]!.find('[aria-label="Reorder block 2"]').trigger("keydown", { key: "ArrowUp" });

        expect(items(wrapper).map((item) => item.attributes("data-block-type"))).toEqual(["paragraph", "heading"]);
        expect(form.state.content).toEqual([
            { type: "paragraph", data: { body: "B" } },
            { type: "heading", data: { text: "A" } },
        ]);
    });

    it("drops exactly the removed block's entry", async () => {
        const { form, wrapper } = mountBuilder(builderNode([
            { type: "heading", text: "A" },
            { type: "paragraph", body: "B" },
            { type: "heading", text: "C" },
        ]));

        await items(wrapper)[1]!.find('[aria-label="Remove block 2"]').trigger("click");

        expect(form.state.content).toEqual([
            { type: "heading", data: { text: "A" } },
            { type: "heading", data: { text: "C" } },
        ]);
    });
});

describe("index-stable error routing at the deeper key (N2, four segments)", () => {
    function failOn(form: StubForm, key: string, message: string): void {
        form.submit();
        form.errors[key] = message;
    }

    it("draws a returned error, keyed content.1.data.body, on the block that occupied index 1 at submit time", async () => {
        const { form, wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }]));

        failOn(form, "content.1.data.body", "The body is required.");
        await nextTick();

        expect(items(wrapper)[1]!.text()).toContain("The body is required.");
        expect(items(wrapper)[0]!.text()).not.toContain("The body is required.");
    });

    it("keeps the error on its own block after a reorder", async () => {
        const { form, wrapper } = mountBuilder(builderNode(
            [{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }],
            { reorderable: true },
        ));

        failOn(form, "content.1.data.body", "The body is required.");
        await nextTick();

        // The paragraph was submitted at index 1 and now moves to the top.
        await items(wrapper)[1]!.find('[aria-label="Reorder block 2"]').trigger("keydown", { key: "ArrowUp" });
        await nextTick();

        expect(items(wrapper)[0]!.attributes("data-block-type")).toBe("paragraph");
        expect(items(wrapper)[0]!.text()).toContain("The body is required.");
        expect(items(wrapper)[1]!.text()).not.toContain("The body is required.");
    });

    it("never lets a block of one type carry an error meant for another type", async () => {
        const { form, wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }]));

        failOn(form, "content.0.data.text", "The text is required.");
        await nextTick();

        expect(items(wrapper)[0]!.attributes("data-block-type")).toBe("heading");
        expect(items(wrapper)[0]!.text()).toContain("The text is required.");
        expect(items(wrapper)[1]!.attributes("data-block-type")).toBe("paragraph");
        expect(items(wrapper)[1]!.text()).not.toContain("The text is required.");
    });

    it("shows no error on a block added after the failed submit", async () => {
        const { form, wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }]), stubForm(), {
            attachTo: document.body,
        });

        failOn(form, "content.0.data.text", "The text is required.");
        await nextTick();

        await openPicker(wrapper);
        pickerItem("Paragraph").click();
        await flushPromises();

        expect(items(wrapper)[0]!.text()).toContain("The text is required.");
        expect(items(wrapper)[1]!.text()).not.toContain("The text is required.");

        wrapper.unmount();
    });
});

describe("survivors stay clean after a removal (ADR-0043 amendment 2 defect class)", () => {
    function failOn(form: StubForm, key: string, message: string): void {
        form.submit();
        form.errors[key] = message;
    }

    it("marks only the block that genuinely failed (positive control)", async () => {
        const { form, wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }]));

        failOn(form, "content.1.data.body", "The body is required.");
        await nextTick();

        expect(markersOf(wrapper, 1).fields).toContain("true");
        expect(markersOf(wrapper, 1).controls).toContain("true");
        expect(markersOf(wrapper, 0).fields).toEqual([undefined]);
        expect(markersOf(wrapper, 0).controls).toEqual([undefined]);
    });

    it("leaves every surviving block's own field unmarked once the blamed block is removed", async () => {
        const { form, wrapper } = mountBuilder(builderNode([
            { type: "heading", text: "A" },
            { type: "paragraph", body: "B" },
            { type: "heading", text: "C" },
        ]));

        failOn(form, "content.1.data.body", "The body is required.");
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove block 2"]').trigger("click");
        await nextTick();

        expect(items(wrapper)).toHaveLength(2);

        for (const position of [0, 1]) {
            expect(markersOf(wrapper, position).fields).toEqual([undefined]);
            expect(markersOf(wrapper, position).controls).toEqual([undefined]);
        }

        // The FIELD-level notice names the removed block, so the reader is told
        // what happened even though no row on screen carries the mark any more.
        const field = fieldErrors(wrapper).join(" ");

        expect(field).toContain("Block 2 was removed");
        expect(field).toContain("The body is required.");
    });

    it("positive control: a genuine failure on a SURVIVING block stays marked when a different, clean block is removed", async () => {
        const { form, wrapper } = mountBuilder(builderNode([
            { type: "heading", text: "A" },
            { type: "paragraph", body: "B" },
        ]));

        // Only the second block failed. Removing the clean first block orphans
        // nothing, so the failure must travel with the surviving row.
        failOn(form, "content.1.data.body", "The body is required.");
        await nextTick();

        await items(wrapper)[0]!.find('[aria-label="Remove block 1"]').trigger("click");
        await nextTick();

        expect(fieldErrors(wrapper)).toEqual([]);
        expect(items(wrapper)[0]!.text()).toContain("The body is required.");
        expect(markersOf(wrapper, 0).fields).toContain("true");
    });

    it("calls clearErrors with the removed block's own keys", async () => {
        const { form, wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }]));

        form.submit();
        form.errors["content.1.data.body"] = "The body is required.";
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove block 2"]').trigger("click");
        await nextTick();

        expect(form.clearedKeys).toContainEqual(["content.1.data.body"]);
        expect(Object.keys(form.errors)).toEqual([]);
    });
});

describe("the picker", () => {
    it("renders the trigger, and opening it lists one entry per template, labelled and in declaration order", async () => {
        const { wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }]), stubForm(), {
            attachTo: document.body,
        });

        expect(wrapper.find('[data-slot="oriel-builder-add"]').exists()).toBe(true);

        await openPicker(wrapper);

        expect(document.body.querySelector('[data-slot="oriel-builder-picker"]')).not.toBeNull();
        expect(pickerItems().map((item) => item.textContent?.trim())).toEqual(["Heading", "Paragraph"]);

        wrapper.unmount();
    });

    it("disables a template's entry at its own maxItems while another type stays enabled", async () => {
        const node = builderNode([{ type: "heading", text: "A" }]);
        node.slots!.template![0]!.props = { ...node.slots!.template![0]!.props, maxItems: 1 };

        const { wrapper } = mountBuilder(node, stubForm(), { attachTo: document.body });

        await openPicker(wrapper);

        expect(pickerItem("Heading").getAttribute("aria-disabled")).toBe("true");
        expect(pickerItem("Paragraph").getAttribute("aria-disabled")).not.toBe("true");

        wrapper.unmount();
    });

    it("disables the trigger outright at the field's own maxItems", () => {
        const node = builderNode([{ type: "heading", text: "A" }], { maxItems: 1 });

        const { wrapper } = mountBuilder(node);

        expect(wrapper.find('[data-slot="oriel-builder-add"]').attributes("disabled")).toBeDefined();
    });

    it("shows the empty state with no blocks, and not once one exists (positive control)", () => {
        const empty = mountBuilder(builderNode([])).wrapper;

        expect(empty.find('[data-slot="oriel-builder-empty"]').text()).toBe("No blocks yet.");

        const withOne = mountBuilder(builderNode([{ type: "heading", text: "A" }])).wrapper;

        expect(withOne.find('[data-slot="oriel-builder-empty"]').exists()).toBe(false);
    });

    /**
     * The menu is a reka DropdownMenu with PORTALLED content, which this repo's
     * action-group and bulk-action suites also only ever drive by CLICK: grep
     * shows neither test file fires a keydown at the trigger or the menu.
     *
     * Tried directly here rather than assumed, with a throwaway experiment
     * against the same mount: a plain click reliably opens the portalled
     * content (proven by every other test in this file). A "keydown Enter" and
     * a "keydown Space" fired at the focused trigger, the way a real keyboard
     * user opens a native <button>-backed menu, did NOT open it under
     * happy-dom, and firing them before a click left the open/close state
     * racy (a later click's content was not queryable at the point a
     * flushPromises() had already resolved, even though focus had by then
     * moved into an item). That is a jsdom/happy-dom-vs-real-browser gap in
     * dispatching synthetic keyboard activation at a Reka trigger, not a
     * defect in OrielBuilder: the same trigger opens correctly on click.
     *
     * Left unasserted rather than faked. The keyboard path (open via
     * Enter/Space, move with ArrowDown/ArrowUp, choose with Enter) is exercised
     * by the playground's Pest browser suite instead (rule 3(b) of this repo's
     * CLAUDE.md).
     */
    it.skip("keyboard: Enter/Space opens the trigger, ArrowDown/Enter selects a template (browser-layer only, see comment above)", () => {
        // Intentionally not implemented under happy-dom; see the comment above.
    });
});

describe("BD5: an unknown stored type is named, not dropped", () => {
    function nodeWithUnknown(): OrielNode {
        const node = builderNode([{ type: "heading", text: "Still a heading" }]);

        node.children = [
            ...node.children!,
            unknownItem("marquee", { speed: "fast", text: "Scrolling news from a plugin nobody installs any more" }),
        ];

        return node;
    }

    it("renders data-unknown-block=true, a placeholder naming the type, and no inputs", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        const { wrapper } = mountBuilder(nodeWithUnknown());

        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();

        const unknown = items(wrapper)[1]!;

        expect(unknown.attributes("data-unknown-block")).toBe("true");
        expect(unknown.attributes("data-block-type")).toBe("marquee");
        expect(unknown.find('[data-slot="oriel-builder-unknown"]').text()).toContain("marquee");
        expect(unknown.findAll("input, textarea")).toHaveLength(0);
    });

    it("round-trips its data untouched inside the submitted value", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        const { form } = mountBuilder(nodeWithUnknown());

        warn.mockRestore();

        expect(form.state.content).toEqual([
            { type: "heading", data: { text: "Still a heading" } },
            { type: "marquee", data: { speed: "fast", text: "Scrolling news from a plugin nobody installs any more" } },
        ]);
    });

    it("warns exactly once via console.warn, naming the unknown type", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        mountBuilder(nodeWithUnknown());

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]![0]).toContain("marquee");
        warn.mockRestore();
    });

    it("renders a known block beside it normally (positive control)", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        const { wrapper } = mountBuilder(nodeWithUnknown());

        warn.mockRestore();

        const known = items(wrapper)[0]!;

        expect(known.attributes("data-unknown-block")).toBeUndefined();
        expect((known.find("input").element as HTMLInputElement).value).toBe("Still a heading");
    });
});

describe("precognitionPatterns()", () => {
    it("returns the field name plus one pattern per field per BLOCK TYPE, covering every template", () => {
        expect(precognitionPatterns(builderNode(), "content")).toEqual([
            "content",
            "content.*.data.text",
            "content.*.data.body",
        ]);
    });
});

/**
 * ADR-0062. A duplicated block shared its `data` object with the block it came
 * from, because the row copy was shallow and a builder's nested write path walks
 * INTO that object to reach `data.text`. The reader's report is the property
 * under test (rule 11): editing the COPY changed the ORIGINAL, on screen and in
 * the payload.
 */
describe("a duplicated block is its own block (ADR-0062)", () => {
    function cloneableBuilder(): OrielNode {
        const node = builderNode([{ type: "heading", text: "Original" }]);
        node.props!.cloneable = true;
        node.props!.translations = { ...(node.props!.translations as object), clone: "Duplicate block :position" };

        return node;
    }

    it("leaves the source block's value alone when the copy is edited", async () => {
        const { form, wrapper } = mountBuilder(cloneableBuilder());

        await wrapper.find('[aria-label="Duplicate block 1"]').trigger("click");
        await nextTick();
        await items(wrapper)[1]!.findAll("input")[0]!.setValue("Edited copy");
        await nextTick();

        // The payload, per rule 9: the DOM alone could show either block's value.
        expect(form.state.content).toEqual([
            { type: "heading", data: { text: "Original" } },
            { type: "heading", data: { text: "Edited copy" } },
        ]);
    });

    it("leaves the source block's rendered value alone too, which is what the reader sees", async () => {
        const { wrapper } = mountBuilder(cloneableBuilder());

        await wrapper.find('[aria-label="Duplicate block 1"]').trigger("click");
        await nextTick();
        await items(wrapper)[1]!.findAll("input")[0]!.setValue("Edited copy");
        await nextTick();

        expect((items(wrapper)[0]!.findAll("input")[0]!.element as HTMLInputElement).value).toBe("Original");
        expect((items(wrapper)[1]!.findAll("input")[0]!.element as HTMLInputElement).value).toBe("Edited copy");
    });

    it("edits the source without touching the copy, the same separation the other way", async () => {
        const { form, wrapper } = mountBuilder(cloneableBuilder());

        await wrapper.find('[aria-label="Duplicate block 1"]').trigger("click");
        await nextTick();
        await items(wrapper)[0]!.findAll("input")[0]!.setValue("Edited source");
        await nextTick();

        expect(form.state.content).toEqual([
            { type: "heading", data: { text: "Edited source" } },
            { type: "heading", data: { text: "Original" } },
        ]);
    });
});

/**
 * ADR-0063, the block chrome. The Builder's half of the shared concern, plus the
 * two picker levers that are its own.
 *
 * ADR-0062's rule-10 table listed these as `truncateItemLabel()` and
 * `itemHeaders()`, which are the REPEATER's names; v5 spells the Builder's
 * `truncateBlockLabel()` and `blockHeaders()`, so the capability is a pair of
 * setters over one wire prop rather than one setter.
 */
describe("the block chrome (ADR-0063)", () => {
    it("draws the block header by default and removes it outright when told to", () => {
        expect(mountBuilder(builderNode([{ type: "heading", text: "A" }])).wrapper
            .find('[data-slot="oriel-builder-item-header"]').exists()).toBe(true);

        const { wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }], { itemHeaders: false }));

        expect(wrapper.find('[data-slot="oriel-builder-item-header"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="oriel-builder-item-label"]').exists()).toBe(false);
    });

    it("leaves a header-less block operable, and its submitted value unchanged", async () => {
        // Chrome must not change what posts, which is what makes this the
        // interesting assertion rather than the DOM one.
        const { form, wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }], { itemHeaders: false }));

        await wrapper.findAll("input")[0]!.setValue("Edited with no header");
        await nextTick();

        expect(form.state.content).toEqual([{ type: "heading", data: { text: "Edited with no header" } }]);
    });

    it("truncates a block heading by default and stops when told to", () => {
        expect(mountBuilder(builderNode([{ type: "heading", text: "A" }])).wrapper
            .find('[data-slot="oriel-builder-item-label"]').classes()).toContain("truncate");

        expect(mountBuilder(builderNode([{ type: "heading", text: "A" }], { truncateLabel: false })).wrapper
            .find('[data-slot="oriel-builder-item-label"]').classes()).not.toContain("truncate");
    });

    // ADR-0094. The two flags are a pair with a nesting between them, so the
    // assertion that matters is the INTERACTION, not two independent booleans.
    it("keeps the header row while dropping the words under blockLabels(false)", () => {
        const { wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }], { blockLabels: false }));

        expect(wrapper.find('[data-slot="oriel-builder-item-header"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="oriel-builder-item-label"]').exists()).toBe(false);
    });

    it("numbers a block heading by default and stops when told to", () => {
        const headingOf = (props: Record<string, unknown>) =>
            mountBuilder(builderNode([{ type: "heading", text: "A" }], props)).wrapper
                .get('[data-slot="oriel-builder-item-label"]').text();

        expect(headingOf({})).toBe("Heading 1");
        expect(headingOf({ blockNumbers: false })).toBe("Heading");
    });

    // The position survives the number leaving, which is the whole ground the
    // refusal this replaces rested on.
    it("still names each block by position in its controls without the number", () => {
        const { wrapper } = mountBuilder(
            builderNode([{ type: "heading", text: "A" }], { blockNumbers: false, collapsible: true }),
        );

        expect(wrapper.get('[data-slot="oriel-builder-item-label"]').text()).toBe("Heading");
        expect(wrapper.html()).toContain("Collapse block 1");
    });

    it("aligns the picker trigger where the wire says", () => {
        // reka's DropdownMenu root renders no element and the trigger is as-child,
        // so the button's own parent is already the alignment wrapper.
        const parentOf = (props: Record<string, unknown>) =>
            mountBuilder(builderNode([{ type: "heading" }], props)).wrapper
                .find('[data-slot="oriel-builder-add"]').element.parentElement;

        expect(parentOf({})?.className).toContain("justify-start");
        expect(parentOf({ addActionAlignment: "end" })?.className).toContain("justify-end");
    });
});

/**
 * ADR-0063 V2, the class half of the picker levers. The GEOMETRY (a track's
 * painted width, the panel's painted width) belongs to the browser layer: the
 * first build of these passed a track-count assertion at this layer while the
 * painted menu was ~128px wide and unusable, so nothing here claims a pixel.
 * What this layer owns is which classes ride which element, and that the label
 * is structurally OUTSIDE the entry grid so no track can ever hold it.
 */
describe("the picker levers (ADR-0063 V2)", () => {
    function pickerContent(): HTMLElement | null {
        return document.body.querySelector('[data-slot="oriel-builder-picker"]');
    }

    function entriesWrapper(): HTMLElement | null {
        return document.body.querySelector('[data-slot="oriel-builder-picker-entries"]');
    }

    it("keeps the vendored trigger-width menu and an inert wrapper until the wire declares a lever", async () => {
        const { wrapper } = mountBuilder(builderNode([{ type: "heading", text: "A" }]), stubForm(), {
            attachTo: document.body,
        });

        await openPicker(wrapper);

        expect(pickerContent()?.className).toContain("w-(--reka-dropdown-menu-trigger-width)");
        expect(pickerContent()?.className).not.toContain("w-screen");
        expect(entriesWrapper()).not.toBeNull();
        expect(entriesWrapper()?.className).toBe("");

        wrapper.unmount();
    });

    it("puts w-screen under the declared width token so the max-width bound is the width that paints", async () => {
        const { wrapper } = mountBuilder(
            builderNode([{ type: "heading", text: "A" }], { blockPickerWidth: "2xl" }),
            stubForm(),
            { attachTo: document.body },
        );

        await openPicker(wrapper);

        expect(pickerContent()?.className).toContain("w-screen");
        expect(pickerContent()?.className).toContain("max-w-2xl");
        // The vendored trigger-width class lost the tailwind-merge, so exactly
        // one width utility remains.
        expect(pickerContent()?.className).not.toContain("w-(--reka-dropdown-menu-trigger-width)");

        wrapper.unmount();
    });

    it("maps a breakpoint-keyed column count through the shared grid vocabulary, on the entries wrapper only", async () => {
        const { wrapper } = mountBuilder(
            builderNode([{ type: "heading", text: "A" }], {
                blockPickerColumns: { default: 2, lg: 3 },
                blockPickerWidth: "2xl",
            }),
            stubForm(),
            { attachTo: document.body },
        );

        await openPicker(wrapper);

        const entries = entriesWrapper();

        expect(entries?.className).toContain("grid");
        expect(entries?.className).toContain("grid-cols-2");
        expect(entries?.className).toContain("lg:grid-cols-3");

        // The label sits BESIDE the wrapper, never inside it: the shed build's
        // label became a wrapping grid cell, and structure is what rules that
        // out rather than a span class.
        const label = pickerContent()?.querySelector('[data-slot="dropdown-menu-label"]');

        expect(label).not.toBeNull();
        expect(label?.closest('[data-slot="oriel-builder-picker-entries"]')).toBeNull();

        for (const item of pickerItems()) {
            expect(item.closest('[data-slot="oriel-builder-picker-entries"]')).not.toBeNull();
        }

        wrapper.unmount();
    });

    it("treats a bare column count as the lg-up shorthand the vocabulary already speaks", async () => {
        const { wrapper } = mountBuilder(
            builderNode([{ type: "heading", text: "A" }], { blockPickerColumns: 2, blockPickerWidth: "md" }),
            stubForm(),
            { attachTo: document.body },
        );

        await openPicker(wrapper);

        expect(entriesWrapper()?.className).toContain("grid-cols-1");
        expect(entriesWrapper()?.className).toContain("lg:grid-cols-2");

        wrapper.unmount();
    });

    it("warns and adds nothing for a width token outside the bounded map", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        const { wrapper } = mountBuilder(
            builderNode([{ type: "heading", text: "A" }], { blockPickerWidth: "gigantic" }),
            stubForm(),
            { attachTo: document.body },
        );

        await openPicker(wrapper);

        expect(pickerContent()?.className).not.toContain("w-screen");
        expect(warn).toHaveBeenCalledWith(
            "[oriel] Ignoring an out-of-vocabulary blockPickerWidth value:",
            "gigantic",
        );

        warn.mockRestore();
        wrapper.unmount();
    });
});

/**
 * ADR-0096: v5's addBetweenAction(). The insert primitive was already here as
 * duplicateItem()'s splice; what this adds is a picker per gap, and the thing
 * worth pinning is WHERE a chosen block lands.
 */
describe("the between-item pickers", () => {
    async function openBetween(wrapper: ReturnType<typeof mountBuilder>["wrapper"], index = 0): Promise<void> {
        await wrapper.findAll('[data-slot="oriel-builder-add-between"]')[index]!.trigger("click");
        await flushPromises();
    }

    it("draws one picker per GAP, never after the last block", async () => {
        const { wrapper } = mountBuilder(builderNode(
            [{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }, { type: "heading", text: "C" }],
            { addBetween: true },
        ));

        // Three blocks, two gaps. The slot after the last one is the bottom add
        // control, and drawing both would offer a single position twice.
        expect(wrapper.findAll('[data-slot="oriel-builder-item"]')).toHaveLength(3);
        expect(wrapper.findAll('[data-slot="oriel-builder-add-between"]')).toHaveLength(2);

        // The positive control: without the flag the same builder draws none,
        // so the count above is the FLAG rather than a control that renders
        // unconditionally.
        const plain = mountBuilder(builderNode(
            [{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }],
        ));

        expect(plain.wrapper.findAll('[data-slot="oriel-builder-add-between"]')).toHaveLength(0);
        expect(plain.wrapper.findAll('[data-slot="oriel-builder-add"]')).toHaveLength(1);

        wrapper.unmount();
        plain.wrapper.unmount();
    });

    it("lands the chosen block in the gap it was chosen from, not at the end", async () => {
        const { form, wrapper } = mountBuilder(builderNode(
            [{ type: "heading", text: "A" }, { type: "heading", text: "C" }],
            { addBetween: true },
        ));

        await openBetween(wrapper, 0);
        pickerItem("Paragraph").click();
        await flushPromises();

        // ORDER is the assertion, not the count. A splice that appended would
        // also give three entries, and that is exactly the bug this member can
        // have; only the position tells the two apart.
        expect(form.state.content).toEqual([
            { type: "heading", data: { text: "A" } },
            { type: "paragraph", data: { body: "" } },
            { type: "heading", data: { text: "C" } },
        ]);

        wrapper.unmount();
    });

    it("names every trigger for the block it sits under", async () => {
        const { wrapper } = mountBuilder(builderNode(
            [{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }, { type: "heading", text: "C" }],
            { addBetween: true },
        ));

        // Where Oriel goes past v5, which gives every between-slot one shared
        // word and leaves DOM order to disambiguate. Two triggers reading the
        // same thing is a list a screen reader cannot navigate.
        const names = wrapper
            .findAll('[data-slot="oriel-builder-add-between"]')
            .map((trigger) => trigger.attributes("aria-label"));

        expect(names).toEqual(["Add a block after block 1", "Add a block after block 2"]);
        expect(new Set(names).size).toBe(names.length);

        wrapper.unmount();
    });

    it("goes inert at the field's cap, like the add control it shares a menu with", async () => {
        const { wrapper } = mountBuilder(builderNode(
            [{ type: "heading", text: "A" }, { type: "paragraph", body: "B" }],
            { addBetween: true, maxItems: 2 },
        ));

        expect(wrapper.find('[data-slot="oriel-builder-add-between"]').attributes("disabled")).toBeDefined();
        expect(wrapper.find('[data-slot="oriel-builder-add"]').attributes("disabled")).toBeDefined();

        wrapper.unmount();
    });
});
