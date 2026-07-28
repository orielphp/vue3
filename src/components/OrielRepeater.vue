<script setup lang="ts">
import { ChevronDown, ChevronUp, Copy, GripVertical, Plus, X } from "@lucide/vue";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { computed, inject, nextTick, provide, ref, useId, watch } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { orielFormKey, type OrielFormContext, useOrielField } from "@/composables/orielForm";
import {
    expandedItems,
    orphanedErrorKeys,
    precognitionPatterns,
    type RepeaterItem,
    rowFromNodes,
    submittedKeyFor,
    templateItem,
    withIndex,
} from "@/lib/repeaterItems";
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
}

const props = defineProps<{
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
    translations?: Partial<Translations>;
}>();

const labelId = useId();
const field = computed(() => props.name ?? "");

const parent = inject(orielFormKey, undefined);
const injectedRegistry = inject(registryKey, undefined);
const registry = computed(() => injectedRegistry?.value ?? defaultRegistry());

const { model, validate } = useOrielField<Record<string, unknown>[]>(() => props.name, []);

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
    };

    const template = props.translations?.[key] ?? fallback[key];

    return Object.entries(replacements).reduce(
        (message, [token, value]) => message.replaceAll(`:${token}`, value),
        template,
    );
}

let nextItemId = 0;

/** A blank row, so a field with no default still has a slot to write into. */
function emptyValueFor(node: OrielNode): unknown {
    return registry.value.fieldDefault(node.type)?.(node) ?? "";
}

const template = computed(() => templateItem(props.node));

const items = ref<RepeaterItem[]>([]);
const rows = ref<Record<string, unknown>[]>([]);

// The server-expanded items seed both halves at once: the nodes give the shape,
// their own resolved defaults give the values. Nothing is fetched and nothing is
// re-derived, which is why a FileUpload inside an item arrives already holding a
// retained token rather than a storage path.
function seedFromWire(): void {
    const seeded = expandedItems(props.node);

    items.value = seeded.map((item) => ({
        id: nextItemId++,
        nodes: item.children ?? [],
        label: typeof item.props?.label === "string" ? item.props.label : undefined,
        collapsed: props.collapsed === true,
    }));

    rows.value = seeded.map((item) => rowFromNodes(item.children ?? [], field.value, emptyValueFor));

    // A prefilled modal (ADR-0018 A2) fills the form from the RECORD, and the
    // prefill channel carries values rather than a schema, so the wire subtree
    // this mounted against was expanded with no record behind it. The form
    // therefore already holds the real rows and this component would otherwise
    // overwrite them with its own blank default on the way up. Adopting what is
    // already there is what makes a repeater legal inside a prefilled modal.
    const existing = parent?.value(field.value);

    if (Array.isArray(existing) && existing.length > 0) {
        adopt(existing as Record<string, unknown>[]);

        return;
    }

    commit();
}

/**
 * Takes an externally supplied array of rows as the truth, growing or shrinking
 * the items to match. Items are kept by position, so an adopt that only changes
 * values leaves every id (and therefore every routed error) where it was.
 */
function adopt(next: readonly Record<string, unknown>[]): void {
    const nextItems = next.map((_, index) => items.value[index] ?? blankItem());

    claimOrphans(nextItems);
    rows.value = next.map((row) => ({ ...row }));
    items.value = nextItems;
}

function commit(): void {
    model.value = rows.value.map((row) => ({ ...row }));
}

/**
 * The submit-time snapshot, and the whole of what makes an index-keyed error
 * routable (ADR-0043 N2). It is the item ids in the order the request carried
 * them, so it must be taken when the request LEAVES, not when the array last
 * changed: a reorder after a failed submit changes the array and must NOT change
 * the reading of errors that are already in the bag.
 */
const submittedOrder = ref<number[]>([]);

/**
 * Bag keys the reader has since acted on, so their messages stop being drawn
 * (ADR-0043 amendment, D1). Editing a row is the reader answering the message
 * that row is carrying, and leaving it up until the next submit argues with what
 * they just typed. A repeater needs this more than a scalar field does: after a
 * remove or a reorder its messages are index-routed onto rows the reader may
 * have already fixed, and the deleted-row fallback has no row to edit at all.
 *
 * NOTE this is a deliberate divergence from every other field in Oriel, which
 * holds its error until the next request (OrielForm's setValue does not clear).
 * Elected at the ADR-0043 amendment checkpoint; reversing it means deleting this
 * set and the two calls that write to it.
 */
const dismissed = ref<Set<string>>(new Set());

/**
 * The notices for rows that are gone (ADR-0043 amendment 2, 2026-07-28), each
 * captured at the moment its row left rather than read back out of the bag.
 *
 * Removing a row now DROPS that row's keys from the bag, because a dead row's
 * errors have no owner and every matcher downstream was free to be wrong about
 * them: the ADR-0032 T2 fold marked a wizard step and a tab from a key whose row
 * no reader could see, and the field's own invalid treatment painted rows that
 * had not failed. Dropping the key means the notice has to hold its own message,
 * which is what this is.
 */
const removedNotices = ref<string[]>([]);

function snapshot(): void {
    submittedOrder.value = items.value.map((item) => item.id);
    // A fresh request is a fresh bag, so nothing carries over.
    dismissed.value = new Set();
    removedNotices.value = [];
}

/**
 * Takes over every error in the bag that `next` leaves without a visible owner:
 * captures its message as a notice, then drops the key.
 *
 * Called with the array a shrink is ABOUT to become, so the question it asks is
 * the ADR-0043 amendment's own (D1): not "was a row removed" but "is there an
 * error that can no longer be placed". A row the reader deletes that never
 * failed still orphans nothing and still says nothing.
 */
function claimOrphans(next: readonly RepeaterItem[]): void {
    const orphans = orphanedErrorKeys(parent?.errorKeysFor(field.value) ?? [], field.value, submittedOrder.value, next);

    if (orphans.length === 0) {
        return;
    }

    removedNotices.value = [
        ...removedNotices.value,
        ...orphans.map((orphan) => {
            const message = parent?.errorFor(orphan.key);
            const heading = tr("removed_item", { position: String(orphan.position + 1) });

            return message === undefined ? heading : `${heading} ${message}`;
        }),
    ];

    parent?.clearErrors(orphans.map((orphan) => orphan.key));
}

// Seeded here rather than beside adopt(): adopt() now claims orphaned keys, and
// claiming reads the submit-time snapshot, so the seed cannot run before that
// snapshot's ref exists. It still runs before the reset watcher below, which is
// the ordering that actually matters.
seedFromWire();

parent?.onBeforeSubmit?.(snapshot);

// A reset (ADR-0005 resetOnSuccess) replaces the whole value, and the items have
// to follow it back. Guarded on a real difference so this never fights commit().
watch(
    () => model.value,
    (value) => {
        const next = Array.isArray(value) ? value : [];

        // Compared by CONTENT, not by length. A length guard ignored a prefill
        // that happened to deliver as many rows as the schema had expanded, so
        // an edit modal over a one-row record silently kept the blank row and
        // showed the reader an empty form over saved data.
        if (JSON.stringify(next) === JSON.stringify(rows.value)) {
            return;
        }

        adopt(next as Record<string, unknown>[]);
    },
);

function blankItem(): RepeaterItem {
    return {
        id: nextItemId++,
        nodes: template.value?.children ?? [],
        label: typeof template.value?.props?.label === "string" ? template.value.props.label : undefined,
        collapsed: false,
    };
}

const atMax = computed(() => props.maxItems !== undefined && items.value.length >= props.maxItems);
const atMin = computed(() => props.minItems !== undefined && items.value.length <= props.minItems);

function addItem(): void {
    if (atMax.value || props.disabled === true || template.value === undefined) {
        return;
    }

    items.value = [...items.value, blankItem()];
    rows.value = [...rows.value, rowFromNodes(template.value.children ?? [], field.value, emptyValueFor)];
    commit();
}

function duplicateItem(position: number): void {
    const source = items.value[position];
    const row = rows.value[position];

    if (atMax.value || source === undefined || row === undefined || props.disabled === true) {
        return;
    }

    items.value = [...items.value.slice(0, position + 1), { ...source, id: nextItemId++ }, ...items.value.slice(position + 1)];
    rows.value = [...rows.value.slice(0, position + 1), { ...row }, ...rows.value.slice(position + 1)];
    commit();
}

function removeItem(position: number): void {
    if (atMin.value || props.disabled === true) {
        return;
    }

    const nextItems = items.value.filter((_, index) => index !== position);

    // Before the state changes, so the bag drop and the row's disappearance land
    // in the same render and no matcher ever sees the key without its row.
    claimOrphans(nextItems);
    items.value = nextItems;
    rows.value = rows.value.filter((_, index) => index !== position);
    commit();
}

function move(from: number, to: number): void {
    if (to < 0 || to >= items.value.length) {
        return;
    }

    const nextItems = [...items.value];
    const nextRows = [...rows.value];
    const [item] = nextItems.splice(from, 1);
    const [row] = nextRows.splice(from, 1);

    if (item === undefined || row === undefined) {
        return;
    }

    nextItems.splice(to, 0, item);
    nextRows.splice(to, 0, row);
    items.value = nextItems;
    rows.value = nextRows;
    commit();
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

/**
 * The nested form context every field inside an item resolves against.
 *
 * Reads and writes address this field's own array by position, so reordering the
 * array is all a reorder has to do: a child's name is derived from where its item
 * sits, never stored, so there is no name migration and no state to move.
 */
const nestedContext: OrielFormContext = {
    value: (name) => addressOf(name)?.row[addressOf(name)!.suffix],
    setValue: (name, value) => {
        const address = addressOf(name);

        if (address !== undefined) {
            address.row[address.suffix] = value;
            dismiss(name);
            commit();
        }
    },
    errorFor: (name) => {
        const key = liveKeyFor(name);

        return key === undefined ? undefined : parent?.errorFor(key);
    },
    errorsFor: (name) => {
        const key = liveKeyFor(name);

        return key === undefined ? [] : (parent?.errorsFor(key) ?? []);
    },
    errorKeysFor: (name) => {
        const key = liveKeyFor(name);

        return key === undefined ? [] : (parent?.errorKeysFor(key) ?? []);
    },
    // Forwarded untranslated: the only keys a caller can hold are ones this
    // context's own errorKeysFor() handed out, and those are already qualified in
    // the parent's namespace.
    clearErrors: (keys) => parent?.clearErrors(keys),
    // Per-item live validation is deliberately the array's own check, the same
    // contract ADR-0027 D2 set for every compound field: Precognition scopes a
    // request to the key it was asked about, and asking about one item's field
    // would leave the array rules unrun.
    validate: () => validate(),
    validateOnly: (patterns, outcome) => parent?.validateOnly(patterns, outcome),
    onBeforeSubmit: (callback) => parent?.onBeforeSubmit?.(callback),
};

/**
 * The bag key a child field at its CURRENT name should read, or undefined when
 * it should read nothing: either the item was added after the submit and no key
 * can belong to it, or the reader has already answered this one.
 */
function liveKeyFor(name: string): string | undefined {
    const key = submittedKeyFor(name, field.value, submittedOrder.value, items.value);

    return key === undefined || dismissed.value.has(key) ? undefined : key;
}

/**
 * The reader edited a row, so its message is answered. The whole deleted-row
 * block goes too: it names rows that are no longer on screen, so no edit can
 * ever be aimed at it directly and it would otherwise never clear.
 */
function dismiss(name: string): void {
    const key = submittedKeyFor(name, field.value, submittedOrder.value, items.value);

    if (key !== undefined) {
        dismissed.value = new Set(dismissed.value).add(key);
    }

    removedNotices.value = [];
}

function addressOf(name: string): { row: Record<string, unknown>; suffix: string } | undefined {
    if (!name.startsWith(`${field.value}.`)) {
        return undefined;
    }

    const rest = name.slice(field.value.length + 1);
    const separator = rest.indexOf(".");
    const row = rows.value[Number(rest.slice(0, separator))];

    return row === undefined || separator < 1 ? undefined : { row, suffix: rest.slice(separator + 1) };
}

provide(orielFormKey, nestedContext);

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
    items.value.map((item, position) => ({
        item,
        position,
        heading: item.label ?? tr("item_position", { position: String(position + 1) }),
        nodes: withIndex(item.nodes, field.value, position),
    })),
);

/** The field's own array-level errors, never an item's. */
const ownErrors = computed<string[]>(() => {
    const own = parent?.errorFor(field.value);

    return own === undefined ? [] : [own];
});

/**
 * The field's own errors: the array-level rules, plus the notices for rows that
 * are gone. Both belong to the FIELD, and neither belongs to any row, which is
 * why the treatment they turn on must not reach the rows (see the items list).
 */
const displayErrors = computed(() => {
    const all = [...ownErrors.value, ...removedNotices.value];

    return all.length > 0 ? all : undefined;
});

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
 * for good. useSortable watches its target, so both cases re-bind. The target is
 * a getter that yields null when the field is not reorderable, which is also how
 * it unbinds.
 *
 * `draggable` scopes the drag to items, so nothing else the list ever holds
 * becomes a drag source or a drop target and the index arithmetic cannot skew.
 *
 * And the drop reverts Sortable's own DOM mutation to the node's captured origin
 * before the reorder is applied through state, so Vue's keyed render stays the
 * single source of truth. Reading the new order off the DOM by item id rather
 * than off the event's indices is what makes the revert safe to do first.
 */
let dragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

useSortable(
    () => (props.reorderable === true ? list.value : null),
    [],
    {
        // NOT the default. useSortable only calls tryOnMounted(start) unless
        // this is set, which is the very lifecycle that shipped broken: bound
        // once at mount or never. The table can leave it off because its header
        // row is always rendered; a repeater's list is behind a v-if.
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

/** The reorder itself, driven by item id so it never reads a DOM position. */
function applyOrder(sequence: readonly number[]): void {
    const positionOf = new Map(items.value.map((item, position) => [item.id, position]));
    const ordered = sequence
        .map((id) => positionOf.get(id))
        .filter((position): position is number => position !== undefined);

    if (ordered.length !== items.value.length) {
        return;
    }

    items.value = ordered.map((position) => items.value[position]!);
    rows.value = ordered.map((position) => rows.value[position]!);
    commit();
}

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
    <Field :data-invalid="displayErrors ? true : undefined" data-slot="oriel-repeater">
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
            v-if="renderedItems.length > 0"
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
                <div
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

                    <p class="min-w-0 flex-1 truncate text-sm font-medium" data-slot="oriel-repeater-item-label">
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

                <div v-show="!(collapsible && entry.item.collapsed)" class="flex flex-col gap-4 pt-4">
                    <OrielNodeRenderer
                        v-for="(child, childIndex) in entry.nodes"
                        :key="child.key ?? childIndex"
                        :node="child"
                    />
                </div>
            </li>
        </ul>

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
        <div>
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
