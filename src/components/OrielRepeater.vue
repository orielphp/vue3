<script setup lang="ts">
import Sortable from "sortablejs";
import { computed, inject, onBeforeUnmount, onMounted, provide, ref, useId, watch } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { orielFormKey, type OrielFormContext, useOrielField } from "@/composables/orielForm";
import {
    expandedItems,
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
    commit();
}

seedFromWire();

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

function snapshot(): void {
    submittedOrder.value = items.value.map((item) => item.id);
}

parent?.onBeforeSubmit?.(snapshot);

// A reset (ADR-0005 resetOnSuccess) replaces the whole value, and the items have
// to follow it back. Guarded on a real difference so this never fights commit().
watch(
    () => model.value,
    (value) => {
        const next = Array.isArray(value) ? value : [];

        if (next.length === rows.value.length) {
            return;
        }

        rows.value = next.map((row) => ({ ...row }));
        items.value = next.map((_, index) => items.value[index] ?? blankItem());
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

    items.value = items.value.filter((_, index) => index !== position);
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
    if (event.key === "ArrowUp") {
        event.preventDefault();
        move(position, position - 1);
    } else if (event.key === "ArrowDown") {
        event.preventDefault();
        move(position, position + 1);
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
            commit();
        }
    },
    errorFor: (name) => {
        const key = submittedKeyFor(name, field.value, submittedOrder.value, items.value);

        return key === undefined ? undefined : parent?.errorFor(key);
    },
    errorsFor: (name) => {
        const key = submittedKeyFor(name, field.value, submittedOrder.value, items.value);

        return key === undefined ? [] : (parent?.errorsFor(key) ?? []);
    },
    // Per-item live validation is deliberately the array's own check, the same
    // contract ADR-0027 D2 set for every compound field: Precognition scopes a
    // request to the key it was asked about, and asking about one item's field
    // would leave the array rules unrun.
    validate: () => validate(),
    validateOnly: (patterns, outcome) => parent?.validateOnly(patterns, outcome),
    onBeforeSubmit: (callback) => parent?.onBeforeSubmit?.(callback),
};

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

/** Each item's nodes, re-indexed to wherever the item sits right now. */
const renderedItems = computed(() =>
    items.value.map((item, position) => ({
        item,
        position,
        nodes: withIndex(item.nodes, field.value, position),
    })),
);

/**
 * The errors that belong to no visible item: the reader deleted the row they
 * came from after submitting it. They surface at field level with the position
 * named, because a form that failed and says nothing is worse than one that says
 * something imprecise.
 */
const orphanedErrors = computed<string[]>(() => {
    const bag = parent?.errorsFor(field.value) ?? [];
    const live = new Set(items.value.map((item) => item.id));
    const missing = submittedOrder.value.some((id) => !live.has(id));

    if (!missing || bag.length === 0) {
        return [];
    }

    return [`A row that failed validation has since been removed. ${bag[0] ?? ""}`.trim()];
});

/** The field's own array-level errors, never an item's. */
const ownErrors = computed<string[]>(() => {
    const own = parent?.errorFor(field.value);

    return own === undefined ? [] : [own];
});

const displayErrors = computed(() => {
    const all = [...ownErrors.value, ...orphanedErrors.value];

    return all.length > 0 ? all : undefined;
});

// The exact patterns a wizard step containing this repeater has to send, exposed
// so the step can ask rather than guess (ADR-0043 I1).
defineExpose({ precognitionPatterns: () => precognitionPatterns(props.node, field.value) });

const list = ref<HTMLElement | null>(null);
let sortable: Sortable | undefined;

onMounted(() => {
    if (props.reorderable === true && list.value) {
        sortable = Sortable.create(list.value, {
            handle: "[data-oriel-repeater-grip]",
            animation: 150,
            onEnd: (event) => {
                if (event.oldIndex !== undefined && event.newIndex !== undefined) {
                    move(event.oldIndex, event.newIndex);
                }
            },
        });
    }
});

onBeforeUnmount(() => sortable?.destroy());
</script>

<template>
    <Field :data-invalid="displayErrors ? true : undefined" data-slot="oriel-repeater">
        <FieldLabel :id="labelId" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <ul
            v-if="renderedItems.length > 0"
            ref="list"
            class="flex flex-col gap-3"
            data-slot="oriel-repeater-items"
        >
            <li
                v-for="entry in renderedItems"
                :key="entry.item.id"
                class="border-input rounded-lg border p-4"
                data-slot="oriel-repeater-item"
                :data-item-id="entry.item.id"
            >
                <div class="flex items-start gap-2">
                    <button
                        v-if="reorderable"
                        type="button"
                        class="text-muted-foreground hover:text-foreground mt-1 cursor-grab"
                        data-oriel-repeater-grip
                        :aria-label="tr('reorder', { position: String(entry.position + 1) })"
                        @keydown="onReorderKeydown($event, entry.position)"
                    >
                        <span aria-hidden="true">⋮⋮</span>
                    </button>

                    <div class="min-w-0 flex-1">
                        <p
                            v-if="entry.item.label"
                            class="mb-2 text-sm font-medium"
                            data-slot="oriel-repeater-item-label"
                        >
                            {{ entry.item.label }}
                        </p>

                        <div v-show="!(collapsible && entry.item.collapsed)" class="flex flex-col gap-4">
                            <OrielNodeRenderer
                                v-for="(child, childIndex) in entry.nodes"
                                :key="child.key ?? childIndex"
                                :node="child"
                            />
                        </div>
                    </div>

                    <div class="flex shrink-0 items-center gap-1">
                        <Button
                            v-if="collapsible"
                            type="button"
                            variant="ghost"
                            size="sm"
                            :aria-expanded="!entry.item.collapsed"
                            :aria-label="tr(entry.item.collapsed ? 'expand' : 'collapse', { position: String(entry.position + 1) })"
                            @click="entry.item.collapsed = !entry.item.collapsed"
                        >
                            <span aria-hidden="true">{{ entry.item.collapsed ? "+" : "–" }}</span>
                        </Button>

                        <Button
                            v-if="cloneable"
                            type="button"
                            variant="ghost"
                            size="sm"
                            :disabled="disabled === true || atMax"
                            :aria-label="tr('clone', { position: String(entry.position + 1) })"
                            @click="duplicateItem(entry.position)"
                        >
                            <span aria-hidden="true">⧉</span>
                        </Button>

                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            :disabled="disabled === true || atMin"
                            :aria-label="tr('remove', { position: String(entry.position + 1) })"
                            @click="removeItem(entry.position)"
                        >
                            <span aria-hidden="true">×</span>
                        </Button>
                    </div>
                </div>
            </li>
        </ul>

        <p v-else class="text-muted-foreground text-sm" data-slot="oriel-repeater-empty">
            {{ tr("add_first") }}
        </p>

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
            {{ addActionLabel ?? "Add item" }}
        </Button>

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="displayErrors" />
    </Field>
</template>
