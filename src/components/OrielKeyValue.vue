<script setup lang="ts">
import { GripVertical, Plus, X } from "@lucide/vue";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { computed, ref, useId, watch } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import type { OrielNode } from "@/protocol";

// An editable key-value field (ADR-0027 D8). The value is an object. Rows are
// local state synced to the object, skipping empty and duplicate keys; a
// duplicate key is blocked with an inline message (the client-side block the
// maintainer elected). reorderable() adds a drag handle and an arrow-key path.
interface KeyValueTranslations {
    remove?: string;
    duplicate?: string;
    reorder?: string;
}

interface Row {
    id: number;
    key: string;
    value: string;
}

// editableKeys, editableValues, addable, and deletable all default TRUE on
// the wire (Filament's own defaults), so the builder omits every one of them
// at that default per ADR-0002 canonical form and emits only the false case.
// Vue coerces an absent boolean prop to false rather than undefined, so
// withDefaults restores the true default when a flag is absent, the same
// pattern OrielDatePicker's native and OrielTagsInput's
// showSuggestionsWhenEmpty use. Getting this wrong would lock every
// existing key-value field in the codebase the moment these props landed.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & {
        keyLabel?: string;
        valueLabel?: string;
        addActionLabel?: string;
        reorderable?: boolean;
        default?: Record<string, string>;
        translations?: KeyValueTranslations;
        editableKeys?: boolean;
        editableValues?: boolean;
        addable?: boolean;
        deletable?: boolean;
        node?: OrielNode;
    }>(),
    { editableKeys: true, editableValues: true, addable: true, deletable: true },
);

const labelId = useId();
const { model, errors, validate } = useOrielField<Record<string, string>>(() => props.name, props.default ?? {});

let localId = 0;

function objectToRows(source: Record<string, string>): Row[] {
    return Object.entries(source ?? {}).map(([key, value]) => ({ id: (localId += 1), key, value: String(value) }));
}

const rows = ref<Row[]>(objectToRows(model.value));

// A row is a duplicate when its non-empty key already appeared in an earlier
// row. Those rows are excluded from the object and flagged inline.
const duplicateIds = computed<Set<number>>(() => {
    const seen = new Set<string>();
    const duplicates = new Set<number>();

    for (const row of rows.value) {
        if (row.key === "") {
            continue;
        }

        if (seen.has(row.key)) {
            duplicates.add(row.id);
        } else {
            seen.add(row.key);
        }
    }

    return duplicates;
});

const duplicateMessage = computed(() => props.translations?.duplicate ?? "Keys must be unique.");

function duplicateMessageId(id: number): string {
    return `${labelId}-duplicate-${id}`;
}

function buildObject(): Record<string, string> {
    const result: Record<string, string> = {};

    for (const row of rows.value) {
        if (row.key !== "" && !duplicateIds.value.has(row.id)) {
            result[row.key] = row.value;
        }
    }

    return result;
}

function objectsEqual(a: Record<string, string>, b: Record<string, string>): boolean {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);

    return aKeys.length === bKeys.length && aKeys.every((key) => a[key] === b[key]);
}

function sync(): void {
    model.value = buildObject();

    if (props.live) {
        validate();
    }
}

function updateKey(row: Row, value: string | number): void {
    row.key = String(value);
    sync();
}

function updateValue(row: Row, value: string | number): void {
    row.value = String(value);
    sync();
}

// Rebuild rows only on an external model change (a reset), never on our own
// sync, so typing does not lose cursor position.
watch(
    () => model.value,
    (value) => {
        if (!objectsEqual(buildObject(), value ?? {})) {
            rows.value = objectToRows(value ?? {});
        }
    },
);

function addRow(): void {
    rows.value.push({ id: (localId += 1), key: "", value: "" });
}

function removeRow(id: number): void {
    rows.value = rows.value.filter((row) => row.id !== id);
    sync();
}

function move(from: number, to: number): void {
    if (to < 0 || to >= rows.value.length) {
        return;
    }

    const next = [...rows.value];
    const [moved] = next.splice(from, 1);

    if (moved === undefined) {
        return;
    }

    next.splice(to, 0, moved);
    rows.value = next;
    sync();
}

function onReorderKeydown(event: KeyboardEvent, index: number): void {
    if (event.key === "ArrowUp") {
        event.preventDefault();
        move(index, index - 1);
    } else if (event.key === "ArrowDown") {
        event.preventDefault();
        move(index, index + 1);
    }
}

// The field-level error list and the whole-field invalid treatment come from the
// server only. A client-known duplicate key is a per-row condition (the offending
// row's key input is flagged and described inline), not a whole-field state, so it
// is deliberately kept out of the field-level treatment (ADR-0027 amendment). The
// still-deferred server-side per-item error routing is a separate, unchanged gap.
const displayErrors = computed(() => (errors.value.length > 0 ? errors.value : undefined));

const invalid = computed(() => (errors.value.length > 0 ? true : undefined));

// Pointer drag through sortablejs (already a dependency), matched by the arrow
// key path above so the reorder is reachable without a mouse (ADR-0025 D5).
const rowsContainer = ref<HTMLElement | null>(null);

/**
 * Bound through useSortable, like its three siblings (OrielRepeater,
 * OrielBuilder, OrielTable) rather than through a Sortable.create() in
 * onMounted, which is what this file did until 2026-09-04. Of the three defects
 * OrielRepeater's own note records for that pattern, TWO DO NOT APPLY here and
 * were checked before the swap: rowsContainer sits behind no v-if, so there is
 * always an element at mount, and the container's only child is the row v-for,
 * so nothing else can become a drag source and the index arithmetic cannot
 * skew. Neither is a reason to convert; being the one consumer that binds a
 * shared dependency its own way is.
 *
 * watchElement mirrors the sibling deliberately. It is not needed for the
 * v-if case, which does not exist here, but reorderable arrives on the wire and
 * a node re-rendered from false to true would otherwise stay unbound for the
 * life of the page.
 *
 * THE THIRD DEFECT STILL APPLIES AND IS NOT FIXED HERE. OrielRepeater reverts
 * Sortable's own DOM mutation to the captured origin before applying the
 * reorder through state, so Vue's keyed render stays the single source of
 * truth; this handler calls move() straight out of onEnd with no such revert.
 * That is a behaviour fix, filed separately as a red-first candidate, and this
 * commit is behaviour-preserving: passing onEnd overrides useSortable's own
 * default onUpdate (moveArrayElement, which would have reverted), so the swap
 * changes nothing about what a drop does.
 */
useSortable(
    () => (props.reorderable === true ? rowsContainer.value : null),
    [],
    {
        watchElement: true,
        handle: "[data-oriel-kv-grip]",
        animation: 150,
        onEnd: (event: Sortable.SortableEvent) => {
            if (event.oldIndex !== undefined && event.newIndex !== undefined) {
                move(event.oldIndex, event.newIndex);
            }
        },
    },
);
</script>

<template>
    <OrielFieldFrame
        :label-for="false"
        :label="label"
        :hidden-label="hiddenLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="displayErrors?.[0]"
        :errors="displayErrors"
        :control-id="labelId"
        :slots="node?.slots"
    >
        <!--
            No single element is this field's control (it is a variable-length
            list of key/value row pairs), so the group container carries both the
            name and the description, per the frame's own carve-out for a
            composite control. It is named by `aria-labelledby` against the
            label the frame draws -- the frame hands that id out as `labelledBy`
            for exactly this case, so a composite control keeps the programmatic
            link to its visible label rather than carrying an `aria-label` copy
            of the same string.
        -->
        <template #control="{ describedBy, labelledBy }">
            <div
                role="group"
                data-slot="key-value"
                :aria-labelledby="labelledBy"
                :aria-invalid="invalid"
                :aria-describedby="describedBy"
                class="flex flex-col gap-2"
            >
                <div
                    v-if="rows.length"
                    class="flex items-center gap-2 text-xs font-medium text-muted-foreground"
                    :class="reorderable ? 'ps-8' : undefined"
                >
                    <span class="flex-1">{{ keyLabel ?? 'Key' }}</span>
                    <span class="flex-1">{{ valueLabel ?? 'Value' }}</span>
                    <span class="w-8" aria-hidden="true" />
                </div>

                <div ref="rowsContainer" data-slot="key-value-rows" class="flex flex-col gap-2">
                    <div v-for="(row, index) in rows" :key="row.id" class="flex flex-col gap-1">
                        <div class="flex items-center gap-2">
                            <button
                                v-if="reorderable"
                                type="button"
                                data-oriel-kv-grip
                                class="inline-flex cursor-grab items-center rounded-md p-1 text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                :aria-label="translations?.reorder ?? 'Reorder row'"
                                :disabled="disabled"
                                @keydown="onReorderKeydown($event, index)"
                            >
                                <GripVertical class="size-4" />
                            </button>
                            <!-- A locked field is readonly rather than disabled (ADR-0060), so
                                 it keeps its place in the tab order -- but readonly alone
                                 looks exactly like an editable input, leaving nothing to
                                 say the lock exists. The muted fill is that signal, and it
                                 is a fill rather than a text treatment so the value keeps
                                 its full contrast. -->
                            <Input
                                :model-value="row.key"
                                class="flex-1 read-only:bg-muted/50"
                                :placeholder="keyLabel ?? 'Key'"
                                :disabled="disabled"
                                :readonly="!editableKeys"
                                :aria-label="keyLabel ?? 'Key'"
                                :aria-invalid="duplicateIds.has(row.id) ? true : undefined"
                                :aria-describedby="duplicateIds.has(row.id) ? duplicateMessageId(row.id) : undefined"
                                @update:model-value="(value) => updateKey(row, value)"
                            />
                            <Input
                                :model-value="row.value"
                                class="flex-1 read-only:bg-muted/50"
                                :placeholder="valueLabel ?? 'Value'"
                                :disabled="disabled"
                                :readonly="!editableValues"
                                :aria-label="valueLabel ?? 'Value'"
                                @update:model-value="(value) => updateValue(row, value)"
                            />
                            <Button
                                v-if="deletable"
                                type="button"
                                data-slot="key-value-remove"
                                variant="ghost"
                                size="icon"
                                :disabled="disabled"
                                :aria-label="translations?.remove ?? 'Remove row'"
                                @click="removeRow(row.id)"
                            >
                                <X class="size-4" />
                            </Button>
                        </div>
                        <!-- The duplicate message is scoped to the offending row and links
                             to its key input through aria-describedby, so the whole field
                             is not flagged for a per-row, client-known condition. -->
                        <p
                            v-if="duplicateIds.has(row.id)"
                            :id="duplicateMessageId(row.id)"
                            class="text-sm text-destructive"
                            :class="reorderable ? 'ps-8' : undefined"
                        >
                            {{ duplicateMessage }}
                        </p>
                    </div>
                </div>

                <Button
                    v-if="addable"
                    type="button"
                    data-slot="key-value-add"
                    variant="outline"
                    size="sm"
                    class="w-fit"
                    :disabled="disabled"
                    @click="addRow"
                >
                    <Plus class="size-4" />
                    {{ addActionLabel ?? 'Add row' }}
                </Button>
            </div>
        </template>
    </OrielFieldFrame>
</template>
