<script setup lang="ts">
import { ChevronDown, ChevronUp, Copy, GripVertical, X } from "@lucide/vue";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { computed, inject, nextTick, provide, ref, useId, watchEffect } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielGridContext from "@/components/layout/OrielGridContext";
import { Button } from "@/components/ui/button";
import OrielBuilderPicker from "@/components/builder/OrielBuilderPicker.vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { orielFormKey } from "@/composables/orielForm";
import { type CollectionItem, useItemCollection } from "@/composables/orielItemCollection";
import { gridColumnsClasses } from "@/lib/gridClasses";
import { precognitionPatterns, rowFromNodes, templateFor, templateItems, withIndex } from "@/lib/itemFields";
import { pickerWidthClass as pickerWidth } from "@/lib/pickerWidth";
import type { OrielNode } from "@/protocol";
import { isDev } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

/**
 * A builder: an ordered list of TYPED blocks (ADR-0043 B1).
 *
 * Everything it shares with the repeater comes from useItemCollection, which is
 * the whole point of the B1 extraction. What is here is the typing, and it lands
 * in three places.
 *
 * THE PICKER IS THE TEMPLATES. Each `template` node is one declared block type
 * carrying its own label, icon and cap, so the menu of things a reader can add is
 * read straight off the templates the client needs anyway. There is no separate
 * list of blocks on the wire.
 *
 * A ROW IS ALREADY THE STORED SHAPE. A block's fields are named
 * `content.0.data.text`, so reading them back produces `{data: {...}}`, and adding
 * the `type` beside it is the entire serialisation step. The value this field
 * holds and the value an author stores are the same object.
 *
 * AN UNKNOWN TYPE IS NAMED, NOT DROPPED (BD5). A stored block whose type this
 * schema no longer declares arrives as a boundary with no fields, and is drawn as
 * a read-only placeholder that says so while its data rides back out untouched on
 * the next submit. v5 filters such a block out of the render while still saving
 * it, so its reader loses content with no sign that it is there.
 */
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

interface Translations {
    remove: string;
    add_first: string;
    item_position: string;
    removed_item: string;
    picker_label: string;
    unknown_block: string;
    reorder?: string;
    clone?: string;
    collapse?: string;
    expand?: string;
    add_between?: string;
}

// ADR-0063. `itemHeaders` and `truncateLabel` are TRUE by default and reach the
// wire only when turned off (ADR-0002 canonical form). Vue coerces an ABSENT
// boolean prop to `false` rather than undefined, so withDefaults is what restores
// the true default — the trap OrielKeyValue, OrielDatePicker's `native` and
// OrielTagsInput's `showSuggestionsWhenEmpty` each already record.
const props = withDefaults(
    defineProps<OrielFieldProps & {
    node: OrielNode;
    minItems?: number;
    maxItems?: number;
    reorderable?: boolean;
    collapsible?: boolean;
    collapsed?: boolean;
    cloneable?: boolean;
    addActionLabel?: string;
    addActionAlignment?: string;
    /**
     * v5's `addBetweenAction()`: a picker between each pair of blocks. Positive
     * only, so a builder that never asked for one stays byte identical.
     */
    addBetween?: boolean;
    itemHeaders?: boolean;
    truncateLabel?: boolean;
    blockLabels?: boolean;
    blockNumbers?: boolean;
    blockPickerColumns?: number | Record<string, number>;
    blockPickerWidth?: string;
    translations?: Partial<Translations>;
    }>(),
    { itemHeaders: true, truncateLabel: true, blockLabels: true, blockNumbers: true },
);

const pickerWidthClass = computed(() => pickerWidth(props.blockPickerWidth, "blockPickerWidth"));

/*
 * The entry grid rides a wrapper INSIDE the menu so the picker label never
 * becomes a grid cell — the second thing the shed build got wrong, its label
 * wrapping to three lines in the first track. gridColumnsClasses returns the
 * track classes only, so `grid` is supplied here (the ADR-0063 lesson: every
 * consumer owns its own display).
 */
const pickerGridClasses = computed(() =>
    props.blockPickerColumns === undefined
        ? undefined
        : ["grid", "gap-1", ...gridColumnsClasses(props.blockPickerColumns, 1)],
);

/** Core normalises left/right to start/end and omits the prop at start. */
const addAlignmentClass = computed(() =>
    props.addActionAlignment === "center"
        ? "justify-center"
        : props.addActionAlignment === "end"
          ? "justify-end"
          : "justify-start",
);

const labelId = useId();
const field = computed(() => props.name ?? "");

const injectedRegistry = inject(registryKey, undefined);
const registry = computed(() => injectedRegistry?.value ?? defaultRegistry());

function tr(key: keyof Translations, replacements: Record<string, string> = {}): string {
    const fallback: Record<keyof Translations, string> = {
        remove: "Remove block :position",
        add_first: "No blocks yet.",
        item_position: "Block :position",
        removed_item: "Block :position was removed after it failed validation.",
        picker_label: "Choose a block type",
        unknown_block: "This block type (:type) is no longer available, and its content is kept as it was saved.",
        reorder: "Reorder block :position",
        clone: "Duplicate block :position",
        collapse: "Collapse block :position",
        expand: "Expand block :position",
        // Past v5 deliberately. v5 gives every between-slot ONE shared label and
        // leaves DOM order to disambiguate, so a screen reader hears the same
        // words N times with nothing to tell them apart.
        add_between: "Add a block after block :position",
    };

    const template = props.translations?.[key] ?? fallback[key];

    return Object.entries(replacements).reduce(
        (message, [token, value]) => message.replaceAll(`:${token}`, value),
        template,
    );
}

/** A blank value, so a field with no default still has a slot to write into. */
function emptyValueFor(node: OrielNode): unknown {
    return registry.value.fieldDefault(node.type)?.(node, registry.value) ?? "";
}

function blockTypeOf(node: OrielNode): string {
    return typeof node.props?.blockType === "string" ? node.props.blockType : "";
}

function labelOf(node: OrielNode): string | undefined {
    return typeof node.props?.label === "string" ? node.props.label : undefined;
}

/**
 * A block's fields, read back into the nested `{data: {...}}` shape their names
 * describe, with the type beside it. An unknown block has no fields to read, so
 * its stored data is carried through verbatim from the placeholder instead, which
 * is what makes tolerance a round trip rather than a deletion.
 */
function rowFor(node: OrielNode): Record<string, unknown> {
    if (node.props?.unknown === true) {
        const kept = node.props?.itemData;

        return { type: blockTypeOf(node), data: typeof kept === "object" && kept !== null ? { ...kept } : {} };
    }

    return {
        type: blockTypeOf(node),
        ...rowFromNodes(node.children ?? [], field.value, emptyValueFor),
    };
}

const collection = useItemCollection({
    field: () => field.value,
    node: () => props.node,
    itemType: "builder-item",
    collapsedByDefault: () => props.collapsed === true,
    disabled: () => props.disabled === true,
    minItems: () => props.minItems,
    maxItems: () => props.maxItems,
    describe: (node) => ({ nodes: node.children ?? [], label: labelOf(node), blockType: blockTypeOf(node) }),
    newRow: (template) => rowFor(template),
    seedRow: (node) => rowFor(node),
    // A prefilled modal or a reset delivers rows with no wire node of their own,
    // so each row's own `type` is what picks the template to describe it from. A
    // row whose type is not declared still gets an item, carrying no fields, so
    // the placeholder path covers a prefill exactly as it covers an expansion.
    describeForRow: (row) => {
        const blockType = typeof row.type === "string" ? row.type : "";
        const template = templateFor(props.node, blockType);

        return template === undefined
            ? { nodes: [], blockType }
            : { nodes: template.children ?? [], label: labelOf(template), blockType };
    },
    removedNotice: (position, message) => {
        const heading = tr("removed_item", { position: String(position + 1) });

        return message === undefined ? heading : `${heading} ${message}`;
    },
});

const { items, atMin, atMax, displayErrors, duplicateItem, removeItem, move, applyOrder } = collection;

/**
 * The picker's menu, which IS the template list. Each entry carries its own cap,
 * because v5's maxItems() is per block as well as per field, so a type can be at
 * its limit while the builder as a whole is not.
 */
const blockTypes = computed(() =>
    templateItems(props.node).map((template) => ({
        template,
        blockType: blockTypeOf(template),
        label: labelOf(template) ?? blockTypeOf(template),
        // The NAME, not the resolved component. Resolving here would run on every
        // builder render, because the picker takes this list as a prop; the menu
        // only paints when it opens, so an unregistered icon would warn on a
        // surface nobody had opened yet. The picker resolves it where it draws it.
        icon: typeof template.props?.icon === "string" ? template.props.icon : null,
        maxItems: typeof template.props?.maxItems === "number" ? template.props.maxItems : undefined,
    })),
);

function countOf(blockType: string): number {
    return items.value.filter((item: CollectionItem) => item.blockType === blockType).length;
}

/** At the field's own cap, at this type's cap, or disabled outright. */
function pickerEntryDisabled(entry: { blockType: string; maxItems?: number }): boolean {
    return (
        props.disabled === true ||
        atMax.value ||
        (entry.maxItems !== undefined && countOf(entry.blockType) >= entry.maxItems)
    );
}

function addBlock(template: OrielNode): void {
    collection.addItem(template);
}

/** v5's addBetweenAction(): the same add, landing after the block it sits under. */
function addBlockAfter(position: number, template: OrielNode): void {
    collection.addItemAt(position, template);
}

/** A type the stored value carries that this schema no longer declares. */
function isUnknown(item: CollectionItem): boolean {
    return templateFor(props.node, item.blockType ?? "") === undefined;
}

/** The column layout this block's own type asked for, if any (per-block columns()). */
function columnsFor(item: CollectionItem): number | Record<string, unknown> | undefined {
    const columns = templateFor(props.node, item.blockType ?? "")?.props?.columns;

    if (typeof columns === "number") {
        return columns;
    }

    return typeof columns === "object" && columns !== null ? (columns as Record<string, unknown>) : undefined;
}

// Named out loud in development, because an unknown block is a schema-versus-data
// mismatch an author wants to know about rather than a state to live with. The
// reader is told by the placeholder; this tells whoever wrote the schema.
watchEffect(() => {
    if (!isDev()) {
        return;
    }

    for (const blockType of new Set(items.value.filter(isUnknown).map((item) => item.blockType))) {
        console.warn(
            `[oriel] The builder "${field.value}" holds a stored block of type "${blockType ?? ""}", which its schema does not declare. It is rendered read-only and its data is preserved on submit.`,
        );
    }
});

function onReorderKeydown(event: KeyboardEvent, position: number): void {
    const id = items.value[position]?.id;

    if (event.key === "ArrowUp") {
        event.preventDefault();
        move(position, position - 1);
    } else if (event.key === "ArrowDown") {
        event.preventDefault();
        move(position, position + 1);
    } else {
        return;
    }

    if (id !== undefined) {
        void focusGrip(id);
    }
}

provide(orielFormKey, collection.nestedContext);

/**
 * Each block's fields re-indexed to wherever it sits now, plus its heading and
 * the column layout its own type asked for.
 *
 * The heading is the block's label followed by its position, which is v5's shape
 * (its blockNumbers() appends the number to the label). ADR-0094 made the number
 * optional, replacing the divergence that numbered unconditionally: the position
 * is in the accessible name of every per-block control anyway, so dropping it
 * from the heading still leaves a reader a way to name a block. An unknown block
 * has no label at all, so it falls back to its position whatever the flag says —
 * a flag that removes the number FROM a label has nothing to remove when there
 * is no label, which is v5's own nesting one level up.
 */
const renderedItems = computed(() =>
    items.value.map((item: CollectionItem, position: number) => ({
        item,
        position,
        unknown: isUnknown(item),
        heading:
            item.label === undefined
                ? tr("item_position", { position: String(position + 1) })
                : props.blockNumbers
                  ? `${item.label} ${position + 1}`
                  : item.label,
        columns: columnsFor(item),
        nodes: withIndex(item.nodes, field.value, position),
    })),
);

// The exact patterns a wizard step containing this builder has to send (ADR-0043
// I1), which for a builder is one per field per BLOCK TYPE, four segments deep.
defineExpose({ precognitionPatterns: () => precognitionPatterns(props.node, field.value) });

const list = ref<HTMLElement | null>(null);

/**
 * The pointer reorder, in the shape ADR-0025 hardened and the repeater's
 * amendment D2 corrected: bound through useSortable with watchElement so an empty
 * list re-binds, scoped with `draggable` so nothing else becomes a drop target,
 * and reverting Sortable's own DOM mutation before the reorder goes through state
 * so Vue's keyed render stays the single source of truth.
 */
let dragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

useSortable(
    () => (props.reorderable === true ? list.value : null),
    [],
    {
        watchElement: true,
        handle: "[data-oriel-builder-grip]",
        draggable: '[data-slot="oriel-builder-item"]',
        animation: 150,
        onStart: (event: Sortable.SortableEvent) => {
            dragOrigin = { item: event.item, nextSibling: event.item.nextSibling };
        },
        onUpdate: (event: Sortable.SortableEvent) => {
            const parentElement = event.from;
            const sequence = Array.from(
                parentElement.querySelectorAll<HTMLElement>('[data-slot="oriel-builder-item"]'),
            )
                .map((element) => Number(element.dataset.itemId))
                .filter((id) => Number.isInteger(id));

            if (dragOrigin !== null) {
                parentElement.insertBefore(dragOrigin.item, dragOrigin.nextSibling);
                dragOrigin = null;
            }

            applyOrder(sequence);
        },
    },
);

/** ADR-0025's focus-follows-grip contract, keyed by item id so focus rides the moved block. */
async function focusGrip(id: number): Promise<void> {
    await nextTick();

    list.value?.querySelector<HTMLElement>(`[data-item-id="${id}"] [data-oriel-builder-grip]`)?.focus();
}
</script>

<template>
    <Field :data-invalid="displayErrors ? true : undefined" data-slot="oriel-builder">
        <FieldLabel :id="labelId" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <!--
            `text-foreground` is load bearing, for the reason ADR-0043 amendment 2
            records on the repeater: the Field above carries
            `data-[invalid=true]:text-destructive`, and a field that ENCLOSES other
            independent Fields would otherwise have its rows inherit that colour
            the moment it holds an error of its own. A block that DID fail still
            reddens, because its own Field sits deeper and sets the colour itself.
        -->
        <ul
            v-if="renderedItems.length > 0"
            ref="list"
            class="text-foreground flex flex-col gap-3"
            data-slot="oriel-builder-items"
        >
            <li
                v-for="entry in renderedItems"
                :key="entry.item.id"
                class="border-input relative rounded-lg border p-4"
                data-slot="oriel-builder-item"
                :data-item-id="entry.item.id"
                :data-block-type="entry.item.blockType"
                :data-unknown-block="entry.unknown ? true : undefined"
            >
                <!--
                    ADR-0063. blockHeaders(false) removes this row outright, as
                    v5's does: it relocates nothing, so the grip, the collapse
                    toggle, the clone and the remove control go with it. Core
                    refuses the flag beside reorderable(), collapsible() or
                    cloneable(), which v5 permits and leaves undrawable.
                -->
                <div
                    v-if="itemHeaders"
                    class="flex items-center gap-2"
                    :class="collapsible && entry.item.collapsed ? undefined : 'border-b border-input pb-2'"
                    data-slot="oriel-builder-item-header"
                >
                    <button
                        v-if="reorderable"
                        type="button"
                        class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring -ml-1 inline-flex cursor-grab items-center rounded-md p-1 focus-visible:outline-2 focus-visible:outline-offset-2"
                        data-oriel-builder-grip
                        :aria-label="tr('reorder', { position: String(entry.position + 1) })"
                        @keydown="onReorderKeydown($event, entry.position)"
                    >
                        <GripVertical class="size-4" aria-hidden="true" />
                    </button>

                    <!--
                        ADR-0094. blockLabels(false) removes the words and keeps
                        the row, which is v5's own split against blockHeaders():
                        v5 gates the whole heading element on $hasBlockLabels
                        (`Builder.php:1598`) with the number nested inside it, so
                        turning labels off takes the number with it whatever
                        blockNumbers() says. The spacer keeps the controls at the
                        end of the row where they sit with a heading present.
                    -->
                    <p
                        v-if="blockLabels"
                        class="min-w-0 flex-1 text-sm font-medium"
                        :class="truncateLabel ? 'truncate' : undefined"
                        data-slot="oriel-builder-item-label"
                    >
                        {{ entry.heading }}
                    </p>
                    <span v-else class="min-w-0 flex-1" aria-hidden="true" />

                    <div class="flex shrink-0 items-center gap-1">
                        <Button
                            v-if="collapsible"
                            type="button"
                            variant="ghost"
                            size="icon"
                            class="aria-expanded:bg-transparent aria-expanded:text-muted-foreground"
                            :aria-expanded="!entry.item.collapsed"
                            :aria-label="tr(entry.item.collapsed ? 'expand' : 'collapse', { position: String(entry.position + 1) })"
                            @click="entry.item.collapsed = !entry.item.collapsed"
                        >
                            <component :is="entry.item.collapsed ? ChevronDown : ChevronUp" class="size-4" aria-hidden="true" />
                        </Button>

                        <Button
                            v-if="cloneable && !entry.unknown"
                            type="button"
                            variant="ghost"
                            size="icon"
                            :disabled="disabled === true || atMax"
                            :aria-label="tr('clone', { position: String(entry.position + 1) })"
                            @click="duplicateItem(entry.position)"
                        >
                            <Copy class="size-4" aria-hidden="true" />
                        </Button>

                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            :disabled="disabled === true || atMin"
                            :aria-label="tr('remove', { position: String(entry.position + 1) })"
                            @click="removeItem(entry.position)"
                        >
                            <X class="size-4" aria-hidden="true" />
                        </Button>
                    </div>
                </div>

                <!--
                    With no header there is nothing above to clear, so the top
                    padding goes with it (rule 3(c): computed geometry, this class
                    being the whole difference between a tidy card and one carrying
                    an empty 16px band above its first field).
                -->
                <div v-show="!(collapsible && entry.item.collapsed)" :class="itemHeaders ? 'pt-4' : undefined">
                    <!--
                        A block this schema no longer declares has no fields to
                        draw, so it says what it is instead of rendering as an
                        empty card. Its data is still in the form value and still
                        goes back on submit (BD5).
                    -->
                    <p
                        v-if="entry.unknown"
                        class="text-muted-foreground text-sm"
                        data-slot="oriel-builder-unknown"
                    >
                        {{ tr("unknown_block", { type: entry.item.blockType ?? "" }) }}
                    </p>

                    <OrielGridContext v-else :nodes="entry.nodes" :columns="entry.columns" :default-columns="1" />
                </div>

                <!--
                    ADR-0096: v5's addBetweenAction(). It renders after every item
                    but the LAST, because the slot after the last item is the
                    bottom add control, and drawing both would offer one position
                    twice.

                    It stays visible while the block above it is COLLAPSED, unlike
                    the block's own body: where a block goes is a decision about
                    the list rather than about that block's contents, and a reader
                    who has collapsed everything to see the shape of the list is
                    exactly the reader who wants to insert into it.
                -->
                <!--
                    IT STRADDLES THE BOUNDARY rather than sitting inside the card,
                    and rule 3(b) is what caught the difference: the first build
                    rendered it as the last thing inside the block above, where
                    every automated assertion still passed (one per gap, named for
                    its position, inserting where it should) while the control
                    read as "add something to THIS block". Absolutely positioned
                    over the card's own bottom edge, it reads as what it is.

                    The offset is the button's half-height plus half the list's
                    `gap-3`, so its centre lands in the middle of the gap rather
                    than on either card.
                -->
                <div
                    v-if="addBetween && entry.position < renderedItems.length - 1"
                    class="absolute inset-x-0 -bottom-5 z-10 flex justify-center"
                    data-slot="oriel-builder-add-between-row"
                >
                    <OrielBuilderPicker
                        :entries="blockTypes"
                        :entry-disabled="pickerEntryDisabled"
                        :trigger-disabled="disabled === true || atMax"
                        :menu-label="tr('picker_label')"
                        :trigger-aria-label="tr('add_between', { position: String(entry.position + 1) })"
                        :width-class="pickerWidthClass"
                        :grid-class="pickerGridClasses"
                        compact
                        trigger-slot="oriel-builder-add-between"
                        @choose="(template: OrielNode) => addBlockAfter(entry.position, template)"
                    />
                </div>
            </li>
        </ul>

        <p v-else class="text-muted-foreground text-sm" data-slot="oriel-builder-empty">
            {{ tr("add_first") }}
        </p>

        <!--
            The wrapper escapes the vendored fieldVariants' `*:w-full`, which
            forces every DIRECT child of a Field to full width and beats `w-fit`
            on source order. The repeater's add control shipped inert for exactly
            this reason; see that fix.
        -->
        <div class="flex" :class="addAlignmentClass">
            <OrielBuilderPicker
                :entries="blockTypes"
                :entry-disabled="pickerEntryDisabled"
                :trigger-disabled="disabled === true || atMax"
                :menu-label="tr('picker_label')"
                :trigger-label="addActionLabel ?? 'Add block'"
                :width-class="pickerWidthClass"
                :grid-class="pickerGridClasses"
                trigger-slot="oriel-builder-add"
                @choose="addBlock"
            />
        </div>

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="displayErrors" />
    </Field>
</template>
