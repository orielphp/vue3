<script setup lang="ts">
import { cellBag } from "@/lib/cellBag";
import { computed, ref } from "vue";
import { Input } from "@/components/ui/input";
import OrielTableEditableSelect, { type EditableColumn } from "@/components/table/OrielTableEditableSelect.vue";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { switchThumbIcon, switchTrackStyle } from "@/lib/switchAppearance";
import { useCellEdit } from "@/composables/orielCellEdit";
import { speakWriteFailure } from "@/composables/orielErrors";
import { useFocusReturn } from "@/composables/orielFocusReturn";
import type { CellEditEndpoint } from "@/composables/orielCellEdit";
import { isDev } from "@/protocol";

/**
 * The editable presentations of a table cell. They reuse the vendored primitives (Switch, Select,
 * Input) rather than the Oriel field adapters, which are bound to useOrielField and a parent
 * form's state and error bag; a cell has neither and commits to its own endpoint on change. The
 * vendored controls are shared, so a switch in a cell and one in a form are the same switch.
 */

const props = defineProps<{
    column: EditableColumn;
    cell: unknown;
    rowKey: string;
    /**
     * The composed accessible name: column label plus row identity. Named controlLabel so it stays
     * a real prop; Vue would route an `aria-label` binding to the fallthrough attrs, which
     * inheritAttrs:false discards.
     */
    controlLabel: string;
    /** Localized chrome: the pending announcement and the failure toast title. */
    savingLabel: string;
    failedLabel: string;
    /** The 419 message: the session expired, so reloading is the way out. */
    expiredLabel: string;
    /**
     * The two per-row option states. A lazy list is absent until it arrives, and an empty dropdown
     * reads as broken, so both states say a word.
     */
    optionsLoadingLabel: string;
    optionsEmptyLabel: string;
    /**
     * The searchable cell's third state: a term that matched nothing, which the listbox modes
     * cannot reach and which differs from a row offering nothing.
     */
    optionsNoResultsLabel: string;
}>();

defineOptions({ inheritAttrs: false });

// The checkbox is a block level flex box, which the cell's text-align does not move.
const checkboxAlignClass = computed<string | undefined>(() => (props.column.align === "center" ? "mx-auto" : props.column.align === "end" ? "ms-auto" : undefined));

const endpoint = computed<CellEditEndpoint>(() => props.column.editable ?? { url: "" });

// A per-row disabled() puts the flag on the locked row's cell rather than the column.
const cellDisabled = computed<boolean>(() => typeof props.cell === "object" && props.cell !== null && (props.cell as { disabled?: unknown }).disabled === true);
const disabled = computed<boolean>(() => endpoint.value.disabled === true || endpoint.value.url === "" || cellDisabled.value);

function readValue(cell: unknown): unknown {
    return typeof cell === "object" && cell !== null && "value" in cell ? (cell as { value: unknown }).value : cell;
}

const { value, pending, commit, revert, serverCell } = useCellEdit<unknown>({
    endpoint: () => ({ ...endpoint.value, disabled: disabled.value }),
    rowKey: props.rowKey,
    column: props.column.key,
    serverValue: () => readValue(props.cell),
    onFailure: (failure) => speakWriteFailure(failure, { expired: props.expiredLabel, failed: props.failedLabel }),
});

// Saving disables the control, which drops its focus to the page body.
let focusedControl: HTMLElement | null = null;
const { afterDispatch } = useFocusReturn(() => focusedControl, pending);

function commitKeepingFocus(next: unknown): void {
    const active = document.activeElement;

    commit(next);

    if (pending.value && active instanceof HTMLElement && active !== document.body) {
        focusedControl = active;
        afterDispatch();
    }
}


// The row's own bag when a closure read the record (an edit's answer carries it too), else the column's.
const inputBag = computed(() => cellBag(serverCell.value ?? props.cell, "extraInputAttributes", props.column.extraInputAttributes));

const switchValue = computed<boolean>(() => value.value === true);
// A ToggleColumn's onIcon, offIcon, onColor and offColor, drawn as the form's toggle draws them.
const switchIcon = computed(() => switchThumbIcon(switchValue.value, props.column));
const switchStyle = computed(() => switchTrackStyle(switchValue.value, props.column));


const draft = ref<string>(String(value.value ?? ""));
const editing = ref(false);

// While the reader is not typing, the field mirrors the authoritative value, so a rollback or a
// server-corrected value shows through.
const inputValue = computed<string>(() => (editing.value ? draft.value : String(value.value ?? "")));

function onInput(event: Event): void {
    editing.value = true;
    draft.value = (event.target as HTMLInputElement).value;
}

/**
 * Commits on blur and on Enter, as v5 binds its input with x-model.lazy, which fires on change
 * only. No debounce, as in v5.
 */
function onCommit(): void {
    if (!editing.value) {
        return;
    }

    editing.value = false;
    commitKeepingFocus(draft.value);
}

/** Escape abandons an uncommitted edit; v5 offers no way out of a cell. */
function onEscape(event: KeyboardEvent): void {
    editing.value = false;
    draft.value = String(value.value ?? "");
    revert();
    (event.target as HTMLInputElement).blur();
}

// An editable type the renderer does not know falls back to read-only text with a development
// warning, as the display types do.
const known = computed<boolean>(() => {
    const type = props.column.type;

    if (type === "toggle" || type === "checkbox" || type === "select" || type === "text-input") {
        return true;
    }

    if (isDev()) {
        console.warn(`[oriel] Unknown editable column type "${type}" for "${props.column.key}"; rendering read-only.`);
    }

    return false;
});
</script>

<template>
    <!--
      data-oriel-pending drives nothing visual; it is the hook the browser suite asserts the
      pending state through, since a spinner in a 32px cell would be noise. The control dims and
      stops accepting input instead.
    -->
    <template v-if="known && column.type === 'toggle'">
        <Switch
            :model-value="switchValue"
            :name="column.editable?.name"
            :disabled="disabled || pending"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            :data-oriel-pending="pending || undefined"
            :style="switchStyle"
            data-slot="table-edit-toggle"
            @update:model-value="commitKeepingFocus($event)"
        >
            <template v-if="switchIcon" #thumb>
                <component :is="switchIcon" aria-hidden="true" class="size-2.5 text-muted-foreground" />
            </template>
        </Switch>
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <!--
      The toggle's cell shape and commit, with a different drawn control: reka's CheckboxRoot
      announces `role="checkbox"` and leaves Enter a no-op, where the switch announces
      `role="switch"` and toggles on Enter.
    -->
    <template v-else-if="known && column.type === 'checkbox'">
        <Checkbox
            :model-value="switchValue"
            :name="column.editable?.name"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            v-bind="inputBag"
            :disabled="disabled || pending"
            :data-oriel-pending="pending || undefined"
            :class="checkboxAlignClass"
            data-slot="table-edit-checkbox"
            @update:model-value="commitKeepingFocus($event === true)"
        />
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <template v-else-if="known && column.type === 'select'">
        <!--
          The cell's controls sit in one row: the select, and the create affordance when the
          column declares one.

          The affordance sits outside the listbox: inside SelectContent it would be a <button> in
          reka's role="listbox", a critical aria-required-children violation, since a listbox's
          children must be options. Outside, it is also reachable without scrolling past every
          option. OrielSelect uses the same shape for the form field.
        -->
        <OrielTableEditableSelect
            :column="column"
            :cell="cell"
            :server-cell="serverCell"
            :row-key="rowKey"
            :control-label="controlLabel"
            :value="value"
            :pending="pending"
            :disabled="disabled"
            :options-loading-label="optionsLoadingLabel"
            :options-empty-label="optionsEmptyLabel"
            :options-no-results-label="optionsNoResultsLabel"
            @commit="commit"
        />
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <template v-else-if="known && column.type === 'text-input'">
        <Input
            :model-value="inputValue"
            :type="column.inputType ?? 'text'"
            :placeholder="column.placeholder"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            v-bind="inputBag"
            :disabled="disabled || pending"
            :data-oriel-pending="pending || undefined"
            data-slot="table-edit-input"
            class="h-8 min-w-48"
            @input="onInput"
            @blur="onCommit"
            @keydown.enter.prevent="onCommit"
            @keydown.escape.prevent="onEscape"
        />
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <span v-else>{{ value === null || value === undefined ? "" : String(value) }}</span>
</template>
