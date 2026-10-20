<script setup lang="ts">
import { ChevronDown, ChevronUp, Copy, X } from "@lucide/vue";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { computed, inject, provide, ref, useId, watchEffect } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielGridContext from "@/components/layout/OrielGridContext";
import OrielConfirmDialog from "@/components/OrielConfirmDialog.vue";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import OrielBuilderPicker from "@/components/builder/OrielBuilderPicker.vue";
import OrielItemActions from "@/components/items/OrielItemActions.vue";
import OrielItemReorder from "@/components/items/OrielItemReorder.vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { orielFormKey } from "@/composables/orielForm";
import { type ItemConfirmation, useItemConfirmation } from "@/composables/orielItemConfirmation";
import { type CollectionItem, useItemCollection } from "@/composables/orielItemCollection";
import { useItemActions } from "@/composables/orielItemActions";
import { gridColumnsClasses } from "@/lib/gridClasses";
import { resolveIcon } from "@/lib/iconRegistry";
import { precognitionPatterns, rowFromNodes, templateFor, templateItems, withIndex } from "@/lib/itemFields";
import { pickerWidthClass as pickerWidth } from "@/lib/pickerWidth";
import type { OrielNode } from "@/protocol";
import { isDev } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

/**
 * A builder: an ordered list of typed blocks. What it shares with the repeater comes from
 * useItemCollection; what is here is the typing.
 *
 * The picker is the templates: each `template` node is one declared block type with its own label,
 * icon and cap, so the menu of addable blocks is read off the templates the client needs anyway.
 *
 * A row is already the stored shape: a block's fields are named `content.0.data.text`, so reading
 * them back produces `{data: {...}}`, and adding `type` beside it is the whole serialisation step.
 *
 * An unknown type is named, not dropped: a stored block whose type the schema no longer declares
 * arrives as a boundary with no fields and is drawn as a read-only placeholder saying so, while
 * its data rides back out untouched on the next submit. v5 filters such a block out of the render
 * while still saving it, so its reader loses sight of content that is there.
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
    move_up?: string;
    move_down?: string;
    clone?: string;
    collapse?: string;
    expand?: string;
    add_between?: string;
    search_prompt?: string;
    no_search_results?: string;
}

// The true-by-default flags reach the wire only when off. Vue coerces an absent boolean prop to
// `false`, so withDefaults restores the true default.
const props = withDefaults(
    defineProps<OrielFieldProps & {
    node: OrielNode;
    minItems?: number;
    maxItems?: number;
    reorderable?: boolean;
    reorderableWithButtons?: boolean;
    reorderableWithDragAndDrop?: boolean;
    addable?: boolean;
    deletable?: boolean;
    /** v5's blockIcons(): each block's icon beside its heading. */
    blockIcons?: boolean;
    collapsible?: boolean;
    collapsed?: boolean;
    cloneable?: boolean;
    /** deleteAction(), cloneAction() and addAction() confirmations: present means confirm first. */
    deleteConfirmation?: ItemConfirmation;
    cloneConfirmation?: ItemConfirmation;
    addActionLabel?: string;
    addActionAlignment?: string;
    /**
     * v5's `addBetweenAction()`: a picker between each pair of blocks. Positive only, so a builder
     * that never asked for one is unchanged.
     */
    addBetween?: boolean;
    itemHeaders?: boolean;
    truncateLabel?: boolean;
    blockLabels?: boolean;
    blockNumbers?: boolean;
    blockPickerColumns?: number | Record<string, number>;
    blockPickerWidth?: string;
    /** v5's block picker search: positive only, the debounce only when non-zero. */
    searchable?: boolean;
    searchDebounce?: number;
    translations?: Partial<Translations>;
    }>(),
    {
        itemHeaders: true,
        truncateLabel: true,
        blockLabels: true,
        blockNumbers: true,
        reorderable: true,
        reorderableWithDragAndDrop: true,
        addable: true,
        deletable: true,
    },
);

const pickerWidthClass = computed(() => pickerWidth(props.blockPickerWidth, "blockPickerWidth"));

/*
 * The entry grid rides a wrapper inside the menu so the picker label never becomes a grid cell.
 * gridColumnsClasses returns track classes only, so `grid` is supplied here: every consumer owns
 * its own display.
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
        move_up: "Move block :position up",
        move_down: "Move block :position down",
        clone: "Duplicate block :position",
        collapse: "Collapse block :position",
        expand: "Expand block :position",
        // Past v5: v5 gives every between-slot one shared label, so a screen reader hears the same
        // words N times with nothing to tell them apart.
        add_between: "Add a block after block :position",
        search_prompt: "Search blocks",
        no_search_results: "No blocks match your search.",
    };

    const template = props.translations?.[key] ?? fallback[key];

    return Object.entries(replacements).reduce(
        (message, [token, value]) => message.replaceAll(`:${token}`, value),
        template,
    );
}

/** A blank value, so a field with no default has a slot to write into. */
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
 * A block's fields, read back into the nested `{data: {...}}` shape their names describe, with the
 * type beside it. An unknown block has no fields, so its stored data is carried through verbatim
 * from the placeholder, which makes tolerance a round trip rather than a deletion.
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
    // A prefilled modal or a reset delivers rows with no wire node, so each row's `type` picks the
    // template to describe it. A row whose type is not declared still gets an item with no fields,
    // so the placeholder path covers a prefill as it covers an expansion.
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
const { open: confirmOpen, chrome: confirmChrome, surface: confirmSurface, guard, confirm } = useItemConfirmation();

/**
 * The picker's menu, which is the template list. Each entry carries its own cap, because v5's
 * maxItems() is per block as well as per field, so a type can be at its limit while the builder is
 * not.
 */
const blockTypes = computed(() =>
    templateItems(props.node).map((template) => ({
        template,
        blockType: blockTypeOf(template),
        label: labelOf(template) ?? blockTypeOf(template),
        // The name, not the resolved component: resolving here runs on every builder render, so an
        // unregistered icon would warn on a menu nobody opened. The picker resolves it where it
        // draws it.
        icon: typeof template.props?.icon === "string" ? template.props.icon : null,
        maxItems: typeof template.props?.maxItems === "number" ? template.props.maxItems : undefined,
    })),
);

function countOf(blockType: string): number {
    return items.value.filter((item: CollectionItem) => item.blockType === blockType).length;
}

function typeAtCap(blockType: string | undefined): boolean {
    const cap = blockTypes.value.find((entry) => entry.blockType === blockType)?.maxItems;

    return cap !== undefined && countOf(blockType ?? "") >= cap;
}

/** At the field's own cap, at this type's cap, or disabled outright. */
function pickerEntryDisabled(entry: { blockType: string; maxItems?: number }): boolean {
    return props.disabled === true || atMax.value || typeAtCap(entry.blockType);
}

/** A copy is an added block of the same type, so its type's cap applies as the picker's does. */
function duplicateBlock(position: number): void {
    if (typeAtCap(items.value[position]?.blockType)) {
        return;
    }

    duplicateItem(position);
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

/** The column layout this block's own type asked for, if any. */
function columnsFor(item: CollectionItem): number | Record<string, unknown> | undefined {
    const columns = templateFor(props.node, item.blockType ?? "")?.props?.columns;

    if (typeof columns === "number") {
        return columns;
    }

    return typeof columns === "object" && columns !== null ? (columns as Record<string, unknown>) : undefined;
}

// Named in development, because an unknown block is a schema-versus-data mismatch an author wants
// to know about. The reader is told by the placeholder; this tells whoever wrote the schema.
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

/** Core folds addable() into cloneable(), and drops reorderable when neither control would draw. */
const showGrip = computed(() => props.reorderable && props.reorderableWithDragAndDrop);
const showMoveButtons = computed(() => props.reorderable && props.reorderableWithButtons === true);
const hasReorder = computed(() => showGrip.value || showMoveButtons.value);
// A duplicate is an added item, so it goes with addable() here too.
const canClone = computed(() => props.cloneable === true && props.addable);
const itemActions = computed(() => props.node.slots?.["item-actions"] ?? []);
const hasItemActions = computed(() => itemActions.value.length > 0);
const { fire: fireItemAction } = useItemActions({
    field: () => field.value,
    disabled: () => props.disabled === true,
    collection,
});

function iconOf(item: CollectionItem): string | null {
    const icon = templateFor(props.node, item.blockType ?? "")?.props?.icon;

    return typeof icon === "string" ? icon : null;
}

/** v5 draws the header only when something is in it, so an emptied one leaves no bare rule. */
function hasHeader(entry: { item: CollectionItem; unknown: boolean }): boolean {
    return (
        props.itemHeaders &&
        (hasReorder.value ||
            (props.blockIcons === true && iconOf(entry.item) !== null) ||
            props.blockLabels ||
            props.collapsible === true ||
            hasItemActions.value ||
            (canClone.value && !entry.unknown) ||
            props.deletable)
    );
}

provide(orielFormKey, collection.nestedContext);

/**
 * Each block's fields re-indexed to wherever it sits now, plus its heading and its type's column
 * layout.
 *
 * The heading is the block's label followed by its position, v5's shape (blockNumbers() appends
 * the number), and the number can be turned off: the position is in the accessible name of every
 * per-block control anyway. An unknown block has no label, so it falls back to its position
 * whatever the flag says.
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

// The patterns a wizard step containing this builder must send: one per field per block type, four
// segments deep.
defineExpose({ precognitionPatterns: () => precognitionPatterns(props.node, field.value) });

const list = ref<HTMLElement | null>(null);

/**
 * The pointer reorder: bound through useSortable with watchElement so an empty list re-binds,
 * scoped with `draggable` so nothing else becomes a drop target, and reverting Sortable's own DOM
 * mutation before the reorder goes through state, so Vue's keyed render stays the source of truth.
 */
let dragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

useSortable(
    () => (showGrip.value && props.disabled !== true ? list.value : null),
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

</script>

<template>
    <!-- data-oriel-builder carries the field name, one anchor per field, as data-oriel-repeater does. -->
    <Field :data-invalid="displayErrors ? true : undefined" data-slot="oriel-builder" :data-oriel-builder="name">
        <FieldLabel :id="labelId" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <!--
          `text-foreground` is load-bearing: the Field above carries
          `data-[invalid=true]:text-destructive`, and a field enclosing other Fields would
          otherwise have its rows inherit that colour whenever it holds an error of its own. A
          block that did fail still reddens, because its own Field sits deeper and sets the
          colour.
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
                  blockHeaders(false) removes this row outright, as v5's does, taking every
                  control with it. Core refuses the flag beside a declared reorder, collapsible(),
                  cloneable() or blockIcons(), which v5 permits and leaves undrawable.
                -->
                <div
                    v-if="hasHeader(entry)"
                    class="flex items-center gap-2"
                    :class="[hasItemActions ? 'flex-wrap' : undefined, collapsible && entry.item.collapsed ? undefined : 'border-b border-input pb-2']"
                    data-slot="oriel-builder-item-header"
                >
                    <OrielItemReorder
                        v-if="hasReorder"
                        kind="builder"
                        class="-ml-1"
                        :position="entry.position"
                        :count="renderedItems.length"
                        :grip="showGrip"
                        :buttons="showMoveButtons"
                        :disabled="disabled === true"
                        :reorder-label="tr('reorder', { position: String(entry.position + 1) })"
                        :move-up-label="tr('move_up', { position: String(entry.position + 1) })"
                        :move-down-label="tr('move_down', { position: String(entry.position + 1) })"
                        @move="(to: number) => move(entry.position, to)"
                    />

                    <component
                        :is="resolveIcon(iconOf(entry.item) ?? '')"
                        v-if="blockIcons && iconOf(entry.item) !== null"
                        class="text-muted-foreground size-4 shrink-0"
                        aria-hidden="true"
                        data-slot="oriel-builder-item-icon"
                    />

                    <!--
                      blockLabels(false) removes the words and keeps the row, v5's split against
                      blockHeaders(): v5 gates the whole heading on `$hasBlockLabels` with the
                      number inside it, so turning labels off takes the number too. The spacer
                      keeps the controls at the row's end.
                    -->
                    <p
                        v-if="blockLabels"
                        class="min-w-0 flex-1 text-sm font-medium"
                        :class="[truncateLabel ? 'truncate' : undefined, hasItemActions ? 'basis-24' : undefined]"
                        data-slot="oriel-builder-item-label"
                    >
                        {{ entry.heading }}
                    </p>
                    <span v-else class="min-w-0 flex-1" aria-hidden="true" />

                    <div :class="hasItemActions ? 'flex min-w-0 flex-wrap items-center justify-end gap-1' : 'flex shrink-0 items-center gap-1'">
                        <OrielItemActions
                            v-if="hasItemActions"
                            :actions="itemActions"
                            :position="entry.position"
                            :disabled="disabled === true"
                            :on-fire="fireItemAction"
                        />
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
                            v-if="canClone && !entry.unknown"
                            type="button"
                            variant="ghost"
                            size="icon"
                            :disabled="disabled === true || atMax || typeAtCap(entry.item.blockType)"
                            :aria-label="tr('clone', { position: String(entry.position + 1) })"
                            @click="guard(cloneConfirmation, () => duplicateBlock(entry.position))"
                        >
                            <Copy class="size-4" aria-hidden="true" />
                        </Button>

                        <Button
                            v-if="deletable"
                            type="button"
                            variant="ghost"
                            size="icon"
                            :disabled="disabled === true || atMin"
                            :aria-label="tr('remove', { position: String(entry.position + 1) })"
                            @click="guard(deleteConfirmation, () => removeItem(entry.position))"
                        >
                            <X class="size-4" aria-hidden="true" />
                        </Button>
                    </div>
                </div>

                <!--
                  With no header there is nothing to clear, so the top padding goes too; otherwise
                  the card carries an empty 16px band above its first field.
                -->
                <div v-show="!(collapsible && entry.item.collapsed)" :class="hasHeader(entry) ? 'pt-4' : undefined">
                    <!--
                      A block the schema no longer declares has no fields to draw, so it says what
                      it is rather than rendering as an empty card. Its data stays in the form
                      value and goes back on submit.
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
                  v5's addBetweenAction(), after every item but the last, where the bottom add
                  control already offers that position. It stays visible while the block above is
                  collapsed: where a block goes is a decision about the list, and a reader who
                  collapsed everything to see the list's shape is the one who wants to insert into
                  it.
                -->
                <!--
                  It straddles the boundary rather than sitting inside the card, where it would
                  read as "add something to this block". The offset is the button's half-height
                  plus half the list's `gap-3`, so its centre lands in the middle of the gap.
                -->
                <div
                    v-if="addable && addBetween && entry.position < renderedItems.length - 1"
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
                        :searchable="searchable"
                        :search-prompt="tr('search_prompt')"
                        :no-search-results="tr('no_search_results')"
                        :search-debounce="searchDebounce"
                        @choose="(template: OrielNode) => addBlockAfter(entry.position, template)"
                    />
                </div>
            </li>
        </ul>

        <p v-else class="text-muted-foreground text-sm" data-slot="oriel-builder-empty">
            {{ tr("add_first") }}
        </p>

        <!--
          The wrapper escapes the vendored fieldVariants' `*:w-full`, which forces every direct
          child of a Field to full width and beats `w-fit` on source order.
        -->
        <div v-if="addable" class="flex" :class="addAlignmentClass">
            <OrielBuilderPicker
                :entries="blockTypes"
                :entry-disabled="pickerEntryDisabled"
                :trigger-disabled="disabled === true || atMax"
                :menu-label="tr('picker_label')"
                :trigger-label="addActionLabel ?? 'Add block'"
                :width-class="pickerWidthClass"
                :grid-class="pickerGridClasses"
                trigger-slot="oriel-builder-add"
                :searchable="searchable"
                :search-prompt="tr('search_prompt')"
                :no-search-results="tr('no_search_results')"
                :search-debounce="searchDebounce"
                @choose="addBlock"
            />
        </div>

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="displayErrors" />

        <AlertDialog v-model:open="confirmOpen">
            <OrielConfirmDialog
                :heading="confirmChrome.heading"
                :description="confirmChrome.description"
                :submit-label="confirmChrome.submitLabel"
                :cancel-label="confirmChrome.cancelLabel"
                :surface="confirmSurface"
                @confirm="confirm"
            />
        </AlertDialog>
    </Field>
</template>
