<script setup lang="ts">
import { ChevronDown, ChevronUp, Copy, Plus, X } from "@lucide/vue";
import { computed, inject, provide, ref } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import OrielItemActions from "@/components/items/OrielItemActions.vue";
import OrielItemReorder from "@/components/items/OrielItemReorder.vue";
import OrielConfirmDialog from "@/components/OrielConfirmDialog.vue";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { orielFormKey } from "@/composables/orielForm";
import { type ItemConfirmation, useItemConfirmation } from "@/composables/orielItemConfirmation";
import { type CollectionItem, type ItemActionOverrides, useItemCollection } from "@/composables/orielItemCollection";
import { useItemActions } from "@/composables/orielItemActions";
import { useRevertingSortable } from "@/composables/orielRevertingSortable";
import { precognitionPatterns, rowFromNodes, simpleRowValue, templateItem, withIndex } from "@/lib/itemFields";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

/**
 * A repeater. It owns one form key holding an ordered array of rows, as KeyValue and a multiple
 * FileUpload do. Its child fields do not write into the form's flat state, because a literal key
 * `items.0.title` is not an array element to Laravel. Instead it provides a nested form context,
 * so a child's ordinary useOrielField() reads and writes a slot of this field's array without
 * knowing it is inside a repeater.
 *
 * That indirection is also where error routing lives: a child asks for the error under its current
 * name, and the nested context answers with the error the server keyed by the index that item held
 * when the form was submitted, so after a failed submit each message travels with its own row when
 * the reader reorders.
 *
 * It reads its own wire node because the items and the template are subtrees it places itself.
 */
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

interface Translations {
    remove: string;
    add_first: string;
    item_position: string;
    removed_item: string;
    reorder?: string;
    move_up?: string;
    move_down?: string;
    clone?: string;
    collapse?: string;
    expand?: string;
    reorder_column?: string;
    actions_column?: string;
}

/** One column heading of a table() rendering, as core serializes it. */
interface RepeaterTableColumn {
    label: string;
    alignment?: string;
    verticalAlignment?: string;
    width?: string;
    wrapHeader?: boolean;
    hiddenHeaderLabel?: boolean;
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
        collapsible?: boolean;
        collapsed?: boolean;
        cloneable?: boolean;
        /**
         * deleteAction(), cloneAction() and addAction() confirmations: present means confirm
         * first.
         */
        deleteConfirmation?: ItemConfirmation;
        cloneConfirmation?: ItemConfirmation;
        addConfirmation?: ItemConfirmation;
        addActionLabel?: string;
        addActionAlignment?: string;
        itemHeaders?: boolean;
        truncateLabel?: boolean;
        simple?: boolean;
        tableColumns?: RepeaterTableColumn[];
        translations?: Partial<Translations>;
    }>(),
    {
        itemHeaders: true,
        truncateLabel: true,
        reorderable: true,
        reorderableWithDragAndDrop: true,
        addable: true,
        deletable: true,
    },
);

/**
 * Where the add control sits. Core normalises `left` and `right` to `start` and `end` and omits
 * the prop at `start`.
 */
const addAlignmentClass = computed(() =>
    props.addActionAlignment === "center"
        ? "justify-center"
        : props.addActionAlignment === "end"
          ? "justify-end"
          : "justify-start",
);

const field = computed(() => props.name ?? "");

const injectedRegistry = inject(registryKey, undefined);
const registry = computed(() => injectedRegistry?.value ?? defaultRegistry());

function tr(key: keyof Translations, replacements: Record<string, string> = {}): string {
    const fallback: Record<keyof Translations, string> = {
        remove: "Remove item :position",
        add_first: "No items yet.",
        item_position: "Item :position",
        removed_item: "Row :position was removed after it failed validation.",
        reorder: "Reorder item :position",
        move_up: "Move item :position up",
        move_down: "Move item :position down",
        clone: "Duplicate item :position",
        collapse: "Collapse item :position",
        expand: "Expand item :position",
        reorder_column: "Reorder",
        actions_column: "Actions",
    };

    const template = props.translations?.[key] ?? fallback[key];

    return Object.entries(replacements).reduce(
        (message, [token, value]) => message.replaceAll(`:${token}`, value),
        template,
    );
}

/** A blank row, so a field with no default has a slot to write into. */
function emptyValueFor(node: OrielNode): unknown {
    return registry.value.fieldDefault(node.type)?.(node, registry.value) ?? "";
}

const template = computed(() => templateItem(props.node));

const simple = computed(() => props.simple === true);
const tableColumns = computed(() => props.tableColumns ?? []);
const isTable = computed(() => tableColumns.value.length > 0);

/**
 * A simple() row is the field's bare value, seeded through the per-type resolver the keyed path
 * uses (emptyValueFor above).
 */
function simpleRow(node: OrielNode): unknown {
    return simpleRowValue(node.children ?? [], field.value, emptyValueFor) ?? "";
}

/**
 * Owning an ordered collection lives in the shared composable: stable ids, the submit-time
 * snapshot that routes an index-keyed error, the nested form context, add, remove, duplicate and
 * reorder, and the drop-keys contract. A repeater is the untyped case, so its hooks are
 * one-liners.
 */
const collection = useItemCollection<unknown>({
    field: () => field.value,
    node: () => props.node,
    itemType: "repeater-item",
    collapsedByDefault: () => props.collapsed === true,
    disabled: () => props.disabled === true,
    minItems: () => props.minItems,
    maxItems: () => props.maxItems,
    describe: (node) => ({
        nodes: node.children ?? [],
        label: typeof node.props?.label === "string" ? node.props.label : undefined,
        // Only a relationship-backed repeater's expanded items carry one; the template never does,
        // so a row made from it is a create by construction.
        recordKey:
            typeof node.props?.recordKey === "string" || typeof node.props?.recordKey === "number" || typeof node.props?.recordKey === "bigint"
                ? node.props.recordKey
                : undefined,
        actionOverrides: node.props?.itemActions as ItemActionOverrides | undefined,
    }),
    newRow: (template) =>
        simple.value ? simpleRow(template) : rowFromNodes(template.children ?? [], field.value, emptyValueFor),
    seedRow: (node) =>
        simple.value ? simpleRow(node) : rowFromNodes(node.children ?? [], field.value, emptyValueFor),
    // One template, so every adopted row is described from it.
    describeForRow: () =>
        template.value === undefined
            ? undefined
            : {
                  nodes: template.value.children ?? [],
                  label: typeof template.value.props?.label === "string" ? template.value.props.label : undefined,
                  actionOverrides: template.value.props?.itemActions as ItemActionOverrides | undefined,
              },
    removedNotice: (position, message) => {
        const heading = tr("removed_item", { position: String(position + 1) });

        return message === undefined ? heading : `${heading} ${message}`;
    },
});

const { items, atMin, atMax, displayErrors, duplicateItem, removeItem, move, applyOrder } = collection;
const { open: confirmOpen, chrome: confirmChrome, surface: confirmSurface, guard, confirm } = useItemConfirmation();

/** The one template a repeater has, so the add control needs no argument. */
function addItem(): void {
    collection.addItem(template.value);
}

/** Core folds addable() into cloneable(), and drops reorderable when neither control would draw. */
const showGrip = computed(() => props.reorderable && props.reorderableWithDragAndDrop);
const showMoveButtons = computed(() => props.reorderable && props.reorderableWithButtons === true);
const hasReorder = computed(() => showGrip.value || showMoveButtons.value);
// A duplicate is an added item, so it goes with addable() here too.
const canClone = computed(() => props.cloneable === true && props.addable);
const itemActions = computed(() => props.node.slots?.["item-actions"] ?? []);
const hasItemActions = computed(() => itemActions.value.length > 0);
// An actions column with no clone or delete carries no translation from core, so tr() falls back.
const hasActionsColumn = computed(() => canClone.value || props.deletable || hasItemActions.value);
const { fire: fireItemAction } = useItemActions({
    field: () => field.value,
    disabled: () => props.disabled === true,
    collection,
});

provide(orielFormKey, collection.nestedContext);

/**
 * Each item's nodes, re-indexed to wherever it sits now, plus its heading.
 *
 * The heading is the label the server resolved for that item when it could, and the item's
 * position when not. A closure itemLabel resolves against the state the server knew, so a
 * client-added item inherits the template's resolution (evaluated against an empty row); a static
 * string is the same for every item.
 *
 * Falling back to a position is a deliberate divergence: v5 draws no heading when its label is
 * empty, leaving several identical-looking rows a reader cannot refer to.
 */
const renderedItems = computed(() =>
    items.value.map((item: CollectionItem, position: number) => ({
        item,
        position,
        heading: item.label ?? tr("item_position", { position: String(position + 1) }),
        nodes: withIndex(item.nodes, field.value, position),
    })),
);

/**
 * The node with its label hidden visually. Both modes suppress the field's visible label as v5's
 * simple() does (`hiddenLabel()`), as a render concern rather than a wire one, so the children
 * stay identical to the stacked rendering's and every control keeps its sr-only name. v5's table
 * shows the column header and the field's label both, and its documented hiddenLabel() workaround
 * erases the mobile view's only labels.
 */
function withHiddenLabel(node: OrielNode): OrielNode {
    return { ...node, props: { ...node.props, hiddenLabel: true } };
}

/**
 * One cell per declared column, paired against the template's order. Pairing is by re-indexed name
 * wherever the template entry has one, because a per-row hidden field is omitted from that item's
 * subtree: positional pairing would shift later cells under the wrong heading, where a name miss
 * empties exactly one cell. An unnamed entry (a layout container) falls back to its template
 * position. Hidden-type nodes pair with no column; hiddenNodesFor() still renders them.
 */
function cellsFor(entry: { nodes: OrielNode[]; position: number }): Array<OrielNode | undefined> {
    const pairable = (template.value?.children ?? []).filter((child) => child.type !== "hidden");
    const nodes = entry.nodes.filter((node) => node.type !== "hidden");

    return pairable.map((templateChild, column) => {
        const templateName = templateChild.props?.name;

        if (typeof templateName === "string") {
            const expected = templateName.replace(`${field.value}.*.`, `${field.value}.${entry.position}.`);
            const match = nodes.find((node) => node.props?.name === expected);

            return match === undefined ? undefined : withHiddenLabel(match);
        }

        const positional = nodes[column];

        return positional === undefined ? undefined : withHiddenLabel(positional);
    });
}

/** The Hidden-type nodes of one row: no column, but their values still ride. */
function hiddenNodesFor(entry: { nodes: OrielNode[] }): OrielNode[] {
    return entry.nodes.filter((node) => node.type === "hidden");
}

/**
 * Whether the column's paired field marks itself required. The header's asterisk derives from the
 * field, where v5's `markAsRequired()` is a second flag an author must keep aligned by hand.
 */
function columnRequired(column: number): boolean {
    const pairable = (template.value?.children ?? []).filter((child) => child.type !== "hidden");

    return pairable[column]?.props?.required === true;
}

/**
 * A column alignment, applied to the header and its cells. The read-only repeatable keeps v5's
 * header-only alignment because its entries have their own alignment(); a form field has no such
 * tuner, so the column is the only source here.
 */
function alignmentClass(alignment: string | undefined): string | undefined {
    if (alignment === "center") {
        return "text-center";
    }

    if (alignment === "end" || alignment === "right") {
        return "text-end";
    }

    return undefined;
}

/**
 * The header's alignment with the start default explicit. A th's UA default is `text-align:
 * center`, so start needs its own class, and it cannot sit in the static list: a static
 * `text-start` beside a bound `text-end` would resolve by stylesheet order. One binding, one
 * alignment class.
 */
function headerAlignmentClass(alignment: string | undefined): string {
    return alignmentClass(alignment) ?? "text-start";
}

/**
 * A column's cross-axis alignment, on its cells only, as v5 reads it on the td; a one-line header
 * row has no cross-axis space. The start default is explicit for the reason headerAlignmentClass
 * gives: a static `align-top` beside a bound `align-middle` would resolve by stylesheet order.
 */
function cellVerticalAlignmentClass(verticalAlignment: string | undefined): string {
    if (verticalAlignment === "center") {
        return "align-middle";
    }

    if (verticalAlignment === "end") {
        return "align-bottom";
    }

    return "align-top";
}

// The patterns a wizard step containing this repeater must send, exposed so the step can ask
// rather than guess.
defineExpose({ precognitionPatterns: () => precognitionPatterns(props.node, field.value) });

const list = ref<HTMLElement | null>(null);

/**
 * The pointer reorder. It binds through useSortable rather than Sortable.create() in onMounted,
 * because the list sits behind a v-if: an empty repeater has no element to bind at mount, and
 * emptying a populated one would destroy it; useSortable watches its target, so both re-bind.
 * `draggable` scopes the drag to items, so nothing else becomes a drag source or drop target and
 * the index arithmetic cannot skew.
 */
useRevertingSortable(() => (showGrip.value && props.disabled !== true ? list.value : null), {
    // Not the default: without it useSortable binds only once, at mount.
    watchElement: true,
    handle: "[data-oriel-repeater-grip]",
    draggable: '[data-slot="oriel-repeater-item"]',
    readOrder: (parent) =>
        Array.from(parent.querySelectorAll<HTMLElement>('[data-slot="oriel-repeater-item"]'))
            .map((element) => Number(element.dataset.itemId))
            .filter((id) => Number.isInteger(id)),
    onReorder: applyOrder,
});

</script>

<template>
    <!--
      data-oriel-repeater carries the field name, as data-oriel-select does: a form may hold
      several repeaters, and a test needs one anchor per field whatever the item count;
      :has()-based scoping fails on an empty field.
    -->
    <OrielFieldFrame
        data-slot="oriel-repeater"
        :data-oriel-repeater="name"
        :label-for="false"
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="displayErrors?.[0]"
        :errors="displayErrors"
        :slots="node.slots"
    >
        <template #control>

        <!--
          `text-foreground` is load-bearing: the Field puts `data-[invalid=true]:text-destructive`
          on the container, and a repeater is the one Field that encloses other Fields, so every
          row would inherit that colour whenever the field carries an error of its own. A row that
          did fail still reddens, since its own Field sits deeper.
        -->
        <ul
            v-if="renderedItems.length > 0 && !simple && !isTable"
            ref="list"
            class="text-foreground flex flex-col gap-3"
            data-slot="oriel-repeater-items"
        >
            <li
                v-for="entry in renderedItems"
                :key="entry.item.id"
                class="border-input rounded-lg border p-4"
                data-slot="oriel-repeater-item"
                :data-item-id="entry.item.id"
            >
                <!--
                  One header row holds the grip, the heading and the item actions, v5's shape,
                  which is what aligns the grip with the heading.
                -->
                <!--
                  The divider separates the header from the fields, so a collapsed item drops it:
                  with nothing below, the rule plus the card's bottom padding would read as a
                  half-rendered row.
                -->
                <!--
                  itemHeaders(false) removes this row outright, as v5 does, taking every control
                  with it. Core refuses the flag beside a declared reorder, collapsible() or
                  cloneable(), which v5 permits and leaves undrawable; the default reorder and
                  removal go quietly.
                -->
                <div
                    v-if="itemHeaders"
                    class="flex items-center gap-2"
                    :class="[hasItemActions ? 'flex-wrap' : undefined, collapsible && entry.item.collapsed ? undefined : 'border-b border-input pb-2']"
                    data-slot="oriel-repeater-item-header"
                >
                    <OrielItemReorder
                        v-if="hasReorder"
                        kind="repeater"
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

                    <p
                        class="min-w-0 flex-1 text-sm font-medium"
                        :class="[truncateLabel ? 'truncate' : undefined, hasItemActions ? 'basis-24' : undefined]"
                        data-slot="oriel-repeater-item-label"
                    >
                        {{ entry.heading }}
                    </p>

                    <div :class="hasItemActions ? 'flex min-w-0 flex-wrap items-center justify-end gap-1' : 'flex shrink-0 items-center gap-1'">
                        <OrielItemActions
                            v-if="hasItemActions"
                            :actions="itemActions"
                            :position="entry.position"
                            :overrides="entry.item.actionOverrides"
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
                            v-if="canClone"
                            type="button"
                            variant="ghost"
                            size="icon"
                            :disabled="disabled === true || atMax"
                            :aria-label="tr('clone', { position: String(entry.position + 1) })"
                            @click="guard(cloneConfirmation, () => duplicateItem(entry.position), entry.position + 1)"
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
                            @click="guard(deleteConfirmation, () => removeItem(entry.position), entry.position + 1)"
                        >
                            <X class="size-4" aria-hidden="true" />
                        </Button>
                    </div>
                </div>

                <!--
                  With no header there is nothing above to clear, so the top padding goes too;
                  otherwise the card carries an empty 16px band above its first field.
                -->
                <div
                    v-show="!(collapsible && entry.item.collapsed)"
                    class="flex flex-col gap-4"
                    :class="itemHeaders ? 'pt-4' : undefined"
                >
                    <OrielNodeRenderer
                        v-for="(child, childIndex) in entry.nodes"
                        :key="child.key ?? childIndex"
                        :node="child"
                    />
                </div>
            </li>
        </ul>

        <!--
          Simple mode: no item header, v5's shape. The one field is the row, its label sr-only via
          withHiddenLabel, and the per-item controls sit inline beside the value.
          `text-foreground` contains the error colour as on the stacked list.
        -->
        <ul
            v-else-if="renderedItems.length > 0 && simple"
            ref="list"
            class="text-foreground flex flex-col gap-2"
            data-slot="oriel-repeater-items"
        >
            <li
                v-for="entry in renderedItems"
                :key="entry.item.id"
                class="flex items-start gap-2"
                data-slot="oriel-repeater-item"
                :data-item-id="entry.item.id"
            >
                <OrielItemReorder
                    v-if="hasReorder"
                    kind="repeater"
                    class="mt-2.5 h-7"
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

                <div class="min-w-0 flex-1" data-slot="oriel-repeater-item-content">
                    <OrielNodeRenderer
                        v-for="(child, childIndex) in entry.nodes"
                        :key="child.key ?? childIndex"
                        :node="withHiddenLabel(child)"
                    />
                </div>

                <OrielItemActions
                    v-if="hasItemActions"
                    class="mt-2"
                    :actions="itemActions"
                    :position="entry.position"
                    :overrides="entry.item.actionOverrides"
                    :disabled="disabled === true"
                    :on-fire="fireItemAction"
                />

                <Button
                    v-if="canClone"
                    type="button"
                    variant="ghost"
                    size="icon"
                    class="mt-2"
                    :disabled="disabled === true || atMax"
                    :aria-label="tr('clone', { position: String(entry.position + 1) })"
                    @click="guard(cloneConfirmation, () => duplicateItem(entry.position), entry.position + 1)"
                >
                    <Copy class="size-4" aria-hidden="true" />
                </Button>

                <Button
                    v-if="deletable"
                    type="button"
                    variant="ghost"
                    size="icon"
                    class="mt-2"
                    :disabled="disabled === true || atMin"
                    :aria-label="tr('remove', { position: String(entry.position + 1) })"
                    @click="guard(deleteConfirmation, () => removeItem(entry.position), entry.position + 1)"
                >
                    <X class="size-4" aria-hidden="true" />
                </Button>
            </li>
        </ul>

        <!--
          Table mode: a table from the xl container width up and, below it, one stacked card per
          row with each field's label shown, as v5's table repeater (`repeater.css`, the
          `@container` block) reshapes it, so a phone sees every column rather than a sideways
          scroll that cut them off.
        -->
        <!--
          [contain:layout] is load-bearing beside overflow-x: Chromium propagates a table's layout
          overflow to the root scroller through its own scroll container once the table outgrows
          the viewport, so the page grew a horizontal scrollbar. Layout containment stops the
          propagation at this box.
        -->
        <div
            v-else-if="renderedItems.length > 0"
            class="text-foreground border-input @container overflow-x-auto rounded-lg border [contain:layout]"
            data-slot="oriel-repeater-table-wrap"
        >
            <!--
              The min-width floor makes a narrow viewport scroll rather than crush: without it the
              browser shrinks the un-widthed column's inputs toward zero while declared widths
              hold. max-content keeps every cell at its intrinsic width and hands the overflow to
              the wrapper; at desktop widths w-full wins.
            -->
            <table class="block w-full text-sm @xl:table @xl:min-w-max" data-slot="oriel-repeater-table">
                <thead class="hidden @xl:table-header-group">
                    <tr class="border-input border-b">
                        <th v-if="hasReorder" scope="col" class="w-10 p-2">
                            <span class="sr-only">{{ tr("reorder_column") }}</span>
                        </th>
                        <th
                            v-for="(column, columnIndex) in tableColumns"
                            :key="columnIndex"
                            scope="col"
                            class="text-muted-foreground p-3 text-sm font-medium"
                            :class="[headerAlignmentClass(column.alignment), column.wrapHeader ? undefined : 'whitespace-nowrap']"
                            :style="column.width ? { width: column.width } : undefined"
                        >
                            <span :class="column.hiddenHeaderLabel ? 'sr-only' : undefined">{{ column.label }}</span><span v-if="columnRequired(columnIndex)" aria-hidden="true" class="text-destructive"> *</span>
                        </th>
                        <th v-if="hasActionsColumn" scope="col" class="w-20 p-2">
                            <span class="sr-only">{{ tr("actions_column") }}</span>
                        </th>
                    </tr>
                </thead>
                <tbody ref="list" class="block @xl:table-row-group">
                    <tr
                        v-for="entry in renderedItems"
                        :key="entry.item.id"
                        class="border-input grid gap-4 border-b p-4 last:border-b-0 @xl:table-row @xl:p-0"
                        data-slot="oriel-repeater-item"
                        :data-item-id="entry.item.id"
                    >
                        <!--
                          The two control cells are padded to centre on the cell inputs, which sit
                          below their visually hidden label's row: 12px of cell padding plus an 8px
                          gap above a 32px input.
                        -->
                        <td v-if="hasReorder" class="block @xl:table-cell @xl:px-2 @xl:pt-5.5 @xl:pb-2 @xl:align-top">
                            <OrielItemReorder
                                kind="repeater"
                                class="h-7"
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
                        </td>
                        <!--
                          A cell can be empty while its header stays: a per-row hidden field is
                          omitted from that item's subtree, and name-keyed pairing empties exactly
                          that cell rather than shifting its neighbours, as v5 draws an empty td.
                        -->
                        <td
                            v-for="(cell, columnIndex) in cellsFor(entry)"
                            :key="columnIndex"
                            class="block @xl:table-cell @xl:p-3 [&_[data-slot=field-label].sr-only]:not-sr-only! @xl:[&_[data-slot=field-label].sr-only]:sr-only!"
                            :class="[
                                alignmentClass(tableColumns[columnIndex]?.alignment),
                                cellVerticalAlignmentClass(tableColumns[columnIndex]?.verticalAlignment),
                            ]"
                            data-slot="oriel-repeater-cell"
                        >
                            <OrielNodeRenderer v-if="cell" :node="cell" />
                            <!--
                              With no actions column, the row's Hidden values ride its last cell.
                            -->
                            <template v-if="!hasActionsColumn && columnIndex === tableColumns.length - 1">
                                <OrielNodeRenderer
                                    v-for="(hiddenNode, hiddenIndex) in hiddenNodesFor(entry)"
                                    :key="hiddenNode.key ?? `hidden-${hiddenIndex}`"
                                    :node="hiddenNode"
                                />
                            </template>
                        </td>
                        <td v-if="hasActionsColumn" class="block @xl:table-cell @xl:px-2 @xl:pt-5 @xl:pb-2 @xl:align-top">
                            <div class="flex justify-end gap-1">
                                <OrielNodeRenderer
                                    v-for="(hiddenNode, hiddenIndex) in hiddenNodesFor(entry)"
                                    :key="hiddenNode.key ?? `hidden-${hiddenIndex}`"
                                    :node="hiddenNode"
                                />
                                <OrielItemActions
                                    v-if="hasItemActions"
                                    :actions="itemActions"
                                    :position="entry.position"
                                    :overrides="entry.item.actionOverrides"
                                    :disabled="disabled === true"
                                    :on-fire="fireItemAction"
                                />
                                <Button
                                    v-if="canClone"
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    :disabled="disabled === true || atMax"
                                    :aria-label="tr('clone', { position: String(entry.position + 1) })"
                                    @click="guard(cloneConfirmation, () => duplicateItem(entry.position), entry.position + 1)"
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
                                    @click="guard(deleteConfirmation, () => removeItem(entry.position), entry.position + 1)"
                                >
                                    <X class="size-4" aria-hidden="true" />
                                </Button>
                            </div>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <p v-else class="text-muted-foreground text-sm" data-slot="oriel-repeater-empty">
            {{ tr("add_first") }}
        </p>

        <!--
          The wrapper is load-bearing: the vendored fieldVariants puts `*:w-full` on the Field,
          compiling to `:is(.*\:w-full > *) { width: 100% }`, which ties with
          `.w-fit` on specificity and comes later, so a direct child of the Field would span the
          whole field and read as a primary action. One level of nesting moves `> *` onto this
          div, and the button sizes to its label.
        -->
        <div v-if="addable" class="flex" :class="addAlignmentClass">
            <Button
                v-if="!atMax"
                type="button"
                variant="outline"
                size="sm"
                class="w-fit"
                :disabled="disabled === true"
                data-slot="oriel-repeater-add"
                @click="guard(addConfirmation, addItem)"
            >
                <Plus class="size-4" aria-hidden="true" />
                {{ addActionLabel ?? "Add item" }}
            </Button>
        </div>

        <AlertDialog v-model:open="confirmOpen">
            <OrielConfirmDialog
                :heading="confirmChrome.heading"
                :description="confirmChrome.description"
                :submit-label="confirmChrome.submitLabel"
                :cancel-label="confirmChrome.cancelLabel"
                :icon="confirmChrome.icon"
                :icon-color="confirmChrome.iconColor ?? confirmChrome.color"
                :surface="confirmSurface"
                @confirm="confirm"
            />
        </AlertDialog>
        </template>
    </OrielFieldFrame>
</template>
