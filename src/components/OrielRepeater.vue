<script setup lang="ts">
import { ChevronDown, ChevronUp, Copy, GripVertical, Plus, X } from "@lucide/vue";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { computed, inject, nextTick, provide, ref, useId } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { orielFormKey } from "@/composables/orielForm";
import { type CollectionItem, useItemCollection } from "@/composables/orielItemCollection";
import { precognitionPatterns, rowFromNodes, simpleRowValue, templateItem, withIndex } from "@/lib/itemFields";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

/**
 * A repeater (ADR-0043).
 *
 * It owns ONE form key holding an ordered array of rows, the same compound
 * contract KeyValue and a multiple FileUpload already follow. Its child fields do
 * not write into the enclosing form's flat state, because a literal key
 * `items.0.title` is not an array element and Laravel would never see it as one.
 * Instead this component PROVIDES a nested form context, so a child field's
 * ordinary useOrielField() call reads and writes a slot of this field's array
 * without knowing it is inside a repeater at all.
 *
 * That indirection is also where the error routing lives. A child asks for the
 * error under its CURRENT name; the nested context answers with the error the
 * server keyed by the index that item occupied when the form was SUBMITTED. So a
 * reader who reorders after a failed submit watches each message travel with its
 * own row, which is the one behaviour this whole design exists for.
 *
 * It reads its own wire node because the items and the template are subtrees it
 * has to place itself, not children to hand to a default slot.
 */
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

interface Translations {
    remove: string;
    add_first: string;
    item_position: string;
    removed_item: string;
    reorder?: string;
    clone?: string;
    collapse?: string;
    expand?: string;
    reorder_column?: string;
    actions_column?: string;
}

/** One column heading of a table() rendering, as core serializes it (ADR-0064 D2). */
interface RepeaterTableColumn {
    label: string;
    alignment?: string;
    verticalAlignment?: string;
    width?: string;
    wrapHeader?: boolean;
    hiddenHeaderLabel?: boolean;
}

// ADR-0063. `itemHeaders` and `truncateLabel` are TRUE by default and reach the
// wire only when turned off (ADR-0002 canonical form). Vue coerces an ABSENT
// boolean prop to `false` rather than undefined, so withDefaults is what restores
// the true default — the trap OrielKeyValue, OrielDatePicker's `native` and
// OrielTagsInput's `showSuggestionsWhenEmpty` each already record. Without it
// every existing repeater in the codebase would have lost its item headers the
// moment these props landed, which is what the suite said the first time.
const props = withDefaults(
    defineProps<{
        node: OrielNode;
        name?: string;
        label?: string;
        helperText?: string;
        hiddenLabel?: boolean;
        required?: boolean;
        disabled?: boolean;
        live?: boolean;
        minItems?: number;
        maxItems?: number;
        reorderable?: boolean;
        collapsible?: boolean;
        collapsed?: boolean;
        cloneable?: boolean;
        addActionLabel?: string;
        addActionAlignment?: string;
        itemHeaders?: boolean;
        truncateLabel?: boolean;
        simple?: boolean;
        tableColumns?: RepeaterTableColumn[];
        translations?: Partial<Translations>;
    }>(),
    { itemHeaders: true, truncateLabel: true },
);

/**
 * Where the add control sits. Core normalises `left`/`right` to `start`/`end` and
 * omits the prop entirely at `start`, so three values map here and absent is start.
 */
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
        remove: "Remove item :position",
        add_first: "No items yet.",
        item_position: "Item :position",
        removed_item: "Row :position was removed after it failed validation.",
        reorder: "Reorder item :position",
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

/** A blank row, so a field with no default still has a slot to write into. */
function emptyValueFor(node: OrielNode): unknown {
    return registry.value.fieldDefault(node.type)?.(node, registry.value) ?? "";
}

const template = computed(() => templateItem(props.node));

const simple = computed(() => props.simple === true);
const tableColumns = computed(() => props.tableColumns ?? []);
const isTable = computed(() => tableColumns.value.length > 0);

/**
 * A simple() row is the field's bare value, seeded through the same per-type
 * resolver the keyed path takes (the ADR-0063 seam, via emptyValueFor above).
 */
function simpleRow(node: OrielNode): unknown {
    return simpleRowValue(node.children ?? [], field.value, emptyValueFor) ?? "";
}

/**
 * Everything about owning an ordered collection of items lives in the shared
 * composable (ADR-0043 B1): the stable ids, the submit-time snapshot that routes
 * an index-keyed error, the nested form context, the add/remove/duplicate/reorder
 * operations, and the drop-keys contract. A repeater is the untyped case of it, so
 * its hooks are all one-liners; the Builder's differ only in which template an add
 * instantiates and in what an item's descriptor carries.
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
        // ADR-0067 D1. Only a relationship-backed repeater's EXPANDED items carry
        // one; the template never does, so a row instantiated from it is a create
        // by construction rather than by a rule anybody had to write.
        recordKey:
            typeof node.props?.recordKey === "string" || typeof node.props?.recordKey === "number"
                ? node.props.recordKey
                : undefined,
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
              },
    removedNotice: (position, message) => {
        const heading = tr("removed_item", { position: String(position + 1) });

        return message === undefined ? heading : `${heading} ${message}`;
    },
});

const { items, atMin, atMax, displayErrors, duplicateItem, removeItem, move, applyOrder } = collection;

/** The one template a repeater has, so the add control needs no argument. */
function addItem(): void {
    collection.addItem(template.value);
}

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
 * Each item's nodes, re-indexed to wherever the item sits right now, plus the
 * heading it draws.
 *
 * A heading is the label the SERVER resolved for that item when it could, and
 * the item's position when it could not (ADR-0043 amendment, D3). A closure
 * itemLabel resolves against the state the server knew, so a client-added item
 * has no resolution of its own and inherits the template's, which was evaluated
 * against an empty row; a static string, by contrast, is the same for every item
 * including the template, so it carries across with nothing to compute.
 *
 * Falling back to a position is a deliberate divergence: v5 guards its heading
 * with filled() and draws none, which leaves a reader with several rows that
 * look identical and no way to refer to one of them.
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
 * The node with its label forced visually hidden. Both modes suppress the
 * field's own visible label the way v5's simple() does (`hiddenLabel()`,
 * Repeater.php:1332, v5.7.6) — but as a RENDER concern rather than a wire one,
 * so the children stay byte-identical to the stacked rendering's and every
 * control keeps its sr-only accessible name. v5's table never suppresses at
 * all: its cells show the column header AND the field's label, and its
 * documented hiddenLabel() workaround erases the mobile card view's only
 * visible labels.
 */
function withHiddenLabel(node: OrielNode): OrielNode {
    return { ...node, props: { ...node.props, hiddenLabel: true } };
}

/**
 * One rendered cell per declared column, paired against the TEMPLATE's order
 * (ADR-0064 D2). Pairing is by re-indexed NAME wherever the template entry has
 * one, because a per-row conditionally hidden field is OMITTED from that item's
 * wire subtree entirely (ADR-0017 D3): positional pairing would shift every
 * later cell under the wrong heading, where a name miss keeps the header and
 * empties exactly the one cell. An unnamed entry (a layout container) falls
 * back to its template position. Hidden-type nodes pair with no column at all;
 * hiddenNodesFor() is what still renders them.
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
 * Whether the column's paired field marks itself required. The header's
 * asterisk DERIVES from the field where v5's `markAsRequired()` is a second,
 * unsynced flag an author must keep aligned by hand (ADR-0064 D2).
 */
function columnRequired(column: number): boolean {
    const pairable = (template.value?.children ?? []).filter((child) => child.type !== "hidden");

    return pairable[column]?.props?.required === true;
}

/**
 * A column alignment, applied to the header AND its cells. The read-only
 * repeatable keeps v5's header-only alignment because its child entries carry
 * an alignment() of their own; a form field has no such tuner, so here the
 * column is the only place a cell's alignment can come from.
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
 * The header's alignment, with the start default EXPLICIT. A th's UA default
 * is `text-align: center`, so start has to be a class of its own — and it
 * cannot sit in the static class list, because these are plain CSS classes
 * with equal specificity: a static `text-start` beside a bound `text-end`
 * resolves by STYLESHEET order, and the visual pass caught the Amount heading
 * painting start-aligned while the `text-end` class sat right there in the
 * DOM. One binding, one alignment class, no fight.
 */
function headerAlignmentClass(alignment: string | undefined): string {
    return alignmentClass(alignment) ?? "text-start";
}

/**
 * A column's CROSS-axis alignment, on its cells only (ADR-0064 amendment
 * 2026-08-17). v5 reads this in exactly one place too, on the td
 * (`Repeater.php:2070`), and a header row one line tall has no cross-axis space
 * to distribute, so there is no header twin here and no divergence to record.
 *
 * The start default is EXPLICIT for the reason headerAlignmentClass above spells
 * out: `align-top` and `align-middle` are plain classes of equal specificity, so
 * a static `align-top` beside a bound `align-middle` would resolve by stylesheet
 * order rather than by intent. One binding, one vertical-align class.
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

// The exact patterns a wizard step containing this repeater has to send, exposed
// so the step can ask rather than guess (ADR-0043 I1).
defineExpose({ precognitionPatterns: () => precognitionPatterns(props.node, field.value) });

const list = ref<HTMLElement | null>(null);

/**
 * The pointer reorder, in the shape the table already proved (ADR-0025's
 * 2026-07-18 hardening amendment). Three things differ from what shipped, and
 * each was its own defect (ADR-0043 amendment, D2).
 *
 * It binds through useSortable rather than a Sortable.create() in onMounted,
 * because the list element is behind a v-if: a repeater that renders empty never
 * had one to bind to, and emptying a populated repeater destroyed the one it had
 * for good. useSortable watches its target, so both cases re-bind.
 *
 * `draggable` scopes the drag to items, so nothing else the list ever holds
 * becomes a drag source or a drop target and the index arithmetic cannot skew.
 *
 * And the drop reverts Sortable's own DOM mutation to the node's captured origin
 * before the reorder is applied through state, so Vue's keyed render stays the
 * single source of truth.
 */
let dragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

useSortable(
    () => (props.reorderable === true ? list.value : null),
    [],
    {
        // NOT the default. useSortable only calls tryOnMounted(start) unless
        // this is set, which is the very lifecycle that shipped broken: bound
        // once at mount or never.
        watchElement: true,
        handle: "[data-oriel-repeater-grip]",
        draggable: '[data-slot="oriel-repeater-item"]',
        animation: 150,
        onStart: (event: Sortable.SortableEvent) => {
            dragOrigin = { item: event.item, nextSibling: event.item.nextSibling };
        },
        onUpdate: (event: Sortable.SortableEvent) => {
            const parentElement = event.from;
            const sequence = Array.from(
                parentElement.querySelectorAll<HTMLElement>('[data-slot="oriel-repeater-item"]'),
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

/**
 * ADR-0025's focus-follows-grip contract, which the repeater shipped without.
 * Moving a keyed item relocates its DOM node, and relocating a node blurs
 * whatever inside it held focus, so without this every arrow press dropped the
 * reader back onto the body. Keyed by item id so focus rides the moved row
 * rather than the position it left.
 */
async function focusGrip(id: number): Promise<void> {
    await nextTick();

    list.value?.querySelector<HTMLElement>(`[data-item-id="${id}"] [data-oriel-repeater-grip]`)?.focus();
}
</script>

<template>
    <!--
        data-oriel-repeater carries the FIELD NAME, the data-oriel-select
        precedent: a form legitimately holds several repeaters, and a test (or
        Playwright's strict locators) needs one anchor per field that exists
        whatever the item count — :has()-based scoping dies on an empty field.
    -->
    <Field :data-invalid="displayErrors ? true : undefined" data-slot="oriel-repeater" :data-oriel-repeater="name">
        <FieldLabel :id="labelId" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <!--
            `text-foreground` is load bearing (ADR-0043 amendment 2). The Field
            above puts `data-[invalid=true]:text-destructive` on the container,
            and a repeater is the only Field in Oriel that ENCLOSES other
            independent Fields, so that colour is inherited by every row's
            labels, headings and values the moment the field carries an error of
            its own. Restoring the ambient colour here stops a failure that
            belongs to the field, or to a row that is gone, from rendering rows
            that never failed as invalid. A row that DID fail still reddens: its
            own Field sits deeper and sets the colour itself.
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
                    One header row holding the grip, the heading and the item
                    actions, the shape v5 uses (fi-fo-repeater-item-header). The
                    grip used to sit beside the whole item with a hand-tuned
                    mt-1, which left it 4px below the heading it was supposed to
                    line up with; sharing a row is what actually aligns them.
                -->
                <!--
                    The divider separates the header from the fields, so a
                    collapsed item drops it: there is nothing under it to divide
                    and the rule plus the card's own bottom padding read as a
                    half-rendered row. The ADR-0032 collapsed-section precedent,
                    which is why this is asserted as geometry rather than as
                    presence.
                -->
                <!--
                    ADR-0063. itemHeaders(false) removes this row outright, which
                    is v5's own behaviour: it relocates nothing, so the grip, the
                    collapse toggle, the clone and the remove control all go with
                    it. Core REFUSES the flag beside reorderable(), collapsible()
                    or cloneable() for exactly that reason, where v5 permits the
                    combination and leaves those controls undrawable. Removal is
                    the one control that goes quietly, there being no deletable()
                    to turn it off with; see docs/05-forms/14-repeater.md.
                -->
                <div
                    v-if="itemHeaders"
                    class="flex items-center gap-2"
                    :class="collapsible && entry.item.collapsed ? undefined : 'border-b border-input pb-2'"
                    data-slot="oriel-repeater-item-header"
                >
                    <button
                        v-if="reorderable"
                        type="button"
                        class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring -ml-1 inline-flex cursor-grab items-center rounded-md p-1 focus-visible:outline-2 focus-visible:outline-offset-2"
                        data-oriel-repeater-grip
                        :aria-label="tr('reorder', { position: String(entry.position + 1) })"
                        @keydown="onReorderKeydown($event, entry.position)"
                    >
                        <GripVertical class="size-4" aria-hidden="true" />
                    </button>

                    <p
                        class="min-w-0 flex-1 text-sm font-medium"
                        :class="truncateLabel ? 'truncate' : undefined"
                        data-slot="oriel-repeater-item-label"
                    >
                        {{ entry.heading }}
                    </p>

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
                            v-if="cloneable"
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
                    The header's own bottom padding and rule are what separated it
                    from the fields, so with no header there is nothing above to
                    clear and the top padding goes with it. Asserted as computed
                    geometry rather than presence (rule 3(c)): this class is the
                    whole difference between a tidy card and one carrying an empty
                    16px band above its first field.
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
            Simple mode (ADR-0064 D1): no item header at all, which is v5's own
            shape — the one field IS the row, its label rendered sr-only via
            withHiddenLabel so every control keeps its accessible name, and the
            per-item controls sit inline beside the value. `text-foreground` is
            the same containment amendment 2 required of the stacked list.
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
                <button
                    v-if="reorderable"
                    type="button"
                    class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring mt-1.5 inline-flex cursor-grab items-center rounded-md p-1 focus-visible:outline-2 focus-visible:outline-offset-2"
                    data-oriel-repeater-grip
                    :aria-label="tr('reorder', { position: String(entry.position + 1) })"
                    @keydown="onReorderKeydown($event, entry.position)"
                >
                    <GripVertical class="size-4" aria-hidden="true" />
                </button>

                <div class="min-w-0 flex-1" data-slot="oriel-repeater-item-content">
                    <OrielNodeRenderer
                        v-for="(child, childIndex) in entry.nodes"
                        :key="child.key ?? childIndex"
                        :node="withHiddenLabel(child)"
                    />
                </div>

                <Button
                    v-if="cloneable"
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
            </li>
        </ul>

        <!--
            Table mode (ADR-0064 D2): a semantic table, at EVERY viewport. v5
            reshapes its rows into stacked cards below xl (display toggles, no
            table semantics left), which is also what makes its documented
            hiddenLabel() advice erase the mobile view's only labels. Oriel
            keeps the table and lets it scroll in its own box instead — the
            wrapper's overflow-x is the rule-3(c) geometry the browser suite
            measures at 390.
        -->
        <!--
            [contain:layout] is load bearing beside the overflow-x. Chromium
            propagates a TABLE's layout overflow to the ROOT scroller straight
            through its own scroll container once the table outgrows the
            viewport, so a squeezed page grew a horizontal scrollbar over
            nothing paintable — the wrap clipped correctly the whole time.
            Layout containment stops the propagation at this box; the visual
            pass measured root scrollWidth 652 over a 390 viewport without it
            and 390 with it, with the wrap's own scroll extents identical.
        -->
        <div
            v-else-if="renderedItems.length > 0"
            class="text-foreground border-input overflow-x-auto rounded-lg border [contain:layout]"
            data-slot="oriel-repeater-table-wrap"
        >
            <!--
                The min-width floor is what makes the 390 squeeze a SCROLL
                rather than a crush: without it the browser shrinks the one
                un-widthed column's inputs toward zero while the declared
                column widths hold, which the visual pass saw as a 40px Item
                input beside an intact 11rem Kind. max-content keeps every
                cell at its intrinsic width and hands the overflow to the
                wrapper's own scroll box; at desktop widths w-full still wins.
            -->
            <table class="w-full min-w-max text-sm" data-slot="oriel-repeater-table">
                <thead>
                    <tr class="border-input border-b">
                        <th v-if="reorderable" scope="col" class="w-10 p-2">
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
                        <th scope="col" class="w-20 p-2">
                            <span class="sr-only">{{ tr("actions_column") }}</span>
                        </th>
                    </tr>
                </thead>
                <tbody ref="list">
                    <tr
                        v-for="entry in renderedItems"
                        :key="entry.item.id"
                        class="border-input border-b last:border-b-0"
                        data-slot="oriel-repeater-item"
                        :data-item-id="entry.item.id"
                    >
                        <td v-if="reorderable" class="p-2 pt-3 align-top">
                            <button
                                type="button"
                                class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring inline-flex cursor-grab items-center rounded-md p-1 focus-visible:outline-2 focus-visible:outline-offset-2"
                                data-oriel-repeater-grip
                                :aria-label="tr('reorder', { position: String(entry.position + 1) })"
                                @keydown="onReorderKeydown($event, entry.position)"
                            >
                                <GripVertical class="size-4" aria-hidden="true" />
                            </button>
                        </td>
                        <!--
                            A cell can be EMPTY while its header stays: a per-row
                            conditionally hidden field is omitted from that item's
                            wire subtree, and name-keyed pairing empties exactly
                            that cell rather than shifting its neighbours (v5
                            reaches the same reader-visible state through an empty
                            fi-hidden td).
                        -->
                        <td
                            v-for="(cell, columnIndex) in cellsFor(entry)"
                            :key="columnIndex"
                            class="p-3"
                            :class="[
                                alignmentClass(tableColumns[columnIndex]?.alignment),
                                cellVerticalAlignmentClass(tableColumns[columnIndex]?.verticalAlignment),
                            ]"
                            data-slot="oriel-repeater-cell"
                        >
                            <OrielNodeRenderer v-if="cell" :node="cell" />
                        </td>
                        <td class="p-2 pt-2.5 align-top">
                            <div class="flex justify-end gap-1">
                                <OrielNodeRenderer
                                    v-for="(hiddenNode, hiddenIndex) in hiddenNodesFor(entry)"
                                    :key="hiddenNode.key ?? `hidden-${hiddenIndex}`"
                                    :node="hiddenNode"
                                />
                                <Button
                                    v-if="cloneable"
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
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <p v-else class="text-muted-foreground text-sm" data-slot="oriel-repeater-empty">
            {{ tr("add_first") }}
        </p>

        <!--
            The wrapper is load bearing, and `w-fit` alone was not. The vendored
            fieldVariants puts `*:w-full` on the Field container
            (ui/field/index.ts), which compiles to `:is(.*\:w-full > *)
            { width: 100% }`. That has the same specificity as `.w-fit` and is
            emitted after it, so a DIRECT child of the Field loses on source
            order and the add control spanned the whole field, reading as a
            primary form action rather than the secondary add it is. The
            vendored file solves this for its own escape hatch structurally
            (`[&>.sr-only]:w-auto`), and one level of nesting is the same move:
            `> *` now matches this div, and the button inside sizes to its
            label. Asserted as computed width rather than presence (rule 3(c)),
            because the class was present the whole time it was doing nothing.
        -->
        <div class="flex" :class="addAlignmentClass">
            <Button
                v-if="!atMax"
                type="button"
                variant="outline"
                size="sm"
                class="w-fit"
                :disabled="disabled === true"
                data-slot="oriel-repeater-add"
                @click="addItem"
            >
                <Plus class="size-4" aria-hidden="true" />
                {{ addActionLabel ?? "Add item" }}
            </Button>
        </div>

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="displayErrors" />
    </Field>
</template>
