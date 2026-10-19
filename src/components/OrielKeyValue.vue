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

// An editable key-value field whose value is an object. Rows are local state synced to the object,
// skipping empty and duplicate keys; a duplicate key is blocked with an inline message.
// reorderable() adds a drag handle and an arrow-key path.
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

// editableKeys, editableValues, addable and deletable default to true, as in v5, so the wire emits
// only false. Vue coerces an absent boolean prop to false, so withDefaults restores the defaults;
// otherwise every key-value field would lock.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & {
        keyLabel?: string;
        valueLabel?: string;
        // Unset, each column's label stands in, as before the pair existed.
        keyPlaceholder?: string;
        valuePlaceholder?: string;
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

// A row is a duplicate when its non-empty key appeared in an earlier row; such rows are excluded
// from the object and flagged inline.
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

// Rows are rebuilt only on an external model change (a reset), never on our own sync, so typing
// keeps the cursor.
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

// The field-level error list and invalid treatment come from the server only. A client-known
// duplicate key is a per-row condition, flagged on the offending row's key input, not a
// whole-field state.
const displayErrors = computed(() => (errors.value.length > 0 ? errors.value : undefined));

const invalid = computed(() => (errors.value.length > 0 ? true : undefined));

// Pointer drag through sortablejs, matched by the arrow-key path above so the reorder is reachable
// without a mouse.
const rowsContainer = ref<HTMLElement | null>(null);

/**
 * Bound through useSortable, like OrielRepeater, OrielBuilder and OrielTable. watchElement lets a
 * node re-rendered with reorderable turned on bind for the rest of the page.
 *
 * Unlike OrielRepeater, this does not revert Sortable's own DOM mutation before applying the
 * reorder through state: onEnd calls move() directly, overriding useSortable's default onUpdate.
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
        :control-id="labelId"
        :slots="node?.slots"
    >
        <!--
          No single element is this field's control (a variable-length list of row pairs), so the
          group container carries the name and the description, the frame's carve-out for a
          composite control. It is named by `aria-labelledby` against the frame's label, which the
          frame hands out as `labelledBy`, keeping the link to the visible label rather than an
          `aria-label` copy.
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
                            <!--
                              A locked field is readonly rather than disabled, so it keeps its tab
                              stop, but readonly alone looks editable. The muted fill signals the
                              lock, as a fill rather than a text treatment so the value keeps full
                              contrast.
                            -->
                            <Input
                                :model-value="row.key"
                                class="flex-1 read-only:bg-muted/50"
                                :placeholder="keyPlaceholder ?? keyLabel ?? 'Key'"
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
                                :placeholder="valuePlaceholder ?? valueLabel ?? 'Value'"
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
                        <!--
                          The duplicate message is scoped to the offending row and linked to its
                          key input through aria-describedby, so the whole field is not flagged
                          for a per-row condition.
                        -->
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
