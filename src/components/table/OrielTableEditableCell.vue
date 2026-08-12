<script setup lang="ts">
import { computed, ref } from "vue";
import { toast } from "vue-sonner";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAsyncOptions } from "@/composables/orielAsyncOptions";
import { useCellEdit } from "@/composables/orielCellEdit";
import { orielErrorMessages } from "@/composables/orielErrors";
import type { CellEditEndpoint } from "@/composables/orielCellEdit";
import { resolveCellEditUrl } from "@/lib/cellEdit";
import { isDev } from "@/protocol";

/**
 * The editable presentations of a table cell (ADR-0033 C1, C2).
 *
 * These reuse the VENDORED primitives (Switch, Select*, Input) rather than the
 * Oriel* form-field adapters. OrielToggle, OrielSelect, and OrielTextInput are
 * all bound to useOrielField, which reads and writes a parent form's state and
 * error bag; a table cell has neither, and it commits to its own endpoint the
 * moment it changes rather than at a form submit. Reusing the adapters would
 * have meant threading a fake form context through every cell. What IS shared
 * is the layer that matters for consistency: the same vendored controls, so a
 * switch in a cell and a switch in a form are the same switch.
 */

interface OptionPair {
    value: unknown;
    label: unknown;
}

interface EditableColumn {
    key: string;
    label?: string;
    type?: string;
    editable?: CellEditEndpoint;
    options?: OptionPair[];
    /**
     * The ADR-0061 V1 marker: this column's options resolve per row, so the list
     * is on the CELL and not here. Positive-only, because Vue coerces an absent
     * boolean prop to false.
     */
    optionsPerRecord?: boolean;
    /** The per-row options endpoint, carrying {key} where the row key goes. */
    optionsUrl?: string;
    placeholder?: string;
    selectablePlaceholder?: boolean;
    inputType?: string;
}

/** A per-row select cell: the value, plus whichever option shape its mode uses. */
interface SelectCell {
    value?: unknown;
    options?: OptionPair[];
    selectedOptions?: OptionPair[];
}

const props = defineProps<{
    column: EditableColumn;
    /** The cell's structured `{ value }` from the wire. */
    cell: unknown;
    rowKey: string;
    /**
     * The composed accessible name (ADR-0033 C1): column label plus row
     * identity. Named controlLabel rather than ariaLabel so it stays a real
     * prop; Vue would otherwise route an `aria-label` binding to the fallthrough
     * attrs, which inheritAttrs:false discards.
     */
    controlLabel: string;
    /** Localized chrome: the pending announcement and the failure toast title. */
    savingLabel: string;
    failedLabel: string;
    /** The 419 message: the session expired, so reloading is the way out. */
    expiredLabel: string;
    /**
     * The two per-row option states (ADR-0061 V1). A lazy list is absent until it
     * arrives and an empty dropdown reads as broken, so both states say a word.
     */
    optionsLoadingLabel: string;
    optionsEmptyLabel: string;
}>();

defineOptions({ inheritAttrs: false });

// The empty-option sentinel. reka's Select cannot carry an empty string as an
// item value, so a "no value" choice rides this token and maps back to null on
// the way out and in.
const EMPTY = "__oriel_empty__";

const endpoint = computed<CellEditEndpoint>(() => props.column.editable ?? { url: "" });
const disabled = computed<boolean>(() => endpoint.value.disabled === true || endpoint.value.url === "");

function readValue(cell: unknown): unknown {
    return typeof cell === "object" && cell !== null && "value" in cell ? (cell as { value: unknown }).value : cell;
}

// The shared non-visit failure strings (ADR-0035 Part B). expiredLabel stays a
// prop because it rides the table's own translations bag, which predates this.
const errors = orielErrorMessages();

const { value, pending, commit, revert } = useCellEdit<unknown>({
    endpoint: { ...endpoint.value, disabled: disabled.value },
    rowKey: props.rowKey,
    column: props.column.key,
    serverValue: () => readValue(props.cell),
    onFailure: ({ message, spokenByServer, expired, throttled }) => {
        // An expired session is not a rejected value. It never reached the
        // application, so there is no server message to defer to and nothing
        // to correct in the cell: the only useful thing to say is reload.
        if (expired) {
            toast.error(props.expiredLabel);

            return;
        }

        // Nor is a throttled edit (ADR-0035 Part B). The app refused to look at
        // it yet, so waiting is the whole instruction; nothing auto-retries.
        if (throttled) {
            toast.error(errors.throttled);

            return;
        }

        // The server's own Notification wins when it sent one; this is the
        // fallback so a rejected edit is never silent (ADR-0033 D3).
        if (spokenByServer) {
            return;
        }

        toast.error(props.failedLabel, { description: message });
    },
});

// ---- toggle ----

const switchValue = computed<boolean>(() => value.value === true);

// ---- select ----

const selectValue = computed<string>(() => {
    const current = value.value;

    return current === null || current === undefined || current === "" ? EMPTY : String(current);
});

// WHERE A CELL'S OPTIONS COME FROM (ADR-0061 V1), in three modes the server
// decides between and this only reads:
//
//   table-wide   the column carries `options`, every row shares them
//   per-row      the CELL carries its own `options`, resolved for that record
//   lazy         the column carries `optionsUrl` and the cell carries only the
//                pair for the value it holds; the list arrives on first open
//
// The whitelist the server enforces is re-derived from the same declaration in
// every mode, so nothing here needs to be trusted for the edit to be safe.
const selectCell = computed<SelectCell>(() => {
    const cell = props.cell;

    return typeof cell === "object" && cell !== null ? (cell as SelectCell) : {};
});

const lazyOptionsUrl = computed<string | undefined>(() => {
    const url = props.column.optionsUrl;

    // The same {key} substitution the edit endpoint uses, on the same helper: a
    // per-row options url without the row key would ask every row the same
    // question, which is why the builder refuses one.
    return url === undefined || url === "" ? undefined : resolveCellEditUrl(url, props.rowKey);
});

const lazy = computed<boolean>(() => lazyOptionsUrl.value !== undefined);

// No search box in a cell yet, so the term stays empty and the composable's
// debounce never runs; what is used is its single unsearched fetch on open,
// deduped per cell, with the throttle and failure handling that already ship.
const optionsQuery = ref("");

const asyncOptions = useAsyncOptions({
    url: () => lazyOptionsUrl.value,
    query: optionsQuery,
    debounceMs: () => 0,
    lazy: () => lazy.value,
});

const selectOptions = computed<OptionPair[]>(() => {
    if (lazy.value) {
        return asyncOptions.results.value;
    }

    return (props.column.optionsPerRecord === true ? selectCell.value.options : props.column.options) ?? [];
});

// Under the lazy mode the list is empty until it has been asked for, which is
// not the same as a row that offers nothing: only the second deserves the empty
// message, and only once the fetch has settled.
const optionsPending = computed<boolean>(() => lazy.value && (asyncOptions.loading.value || !asyncOptions.active.value));

const selectedLabel = computed<string | undefined>(() => {
    const pairs = [...selectOptions.value, ...(selectCell.value.selectedOptions ?? [])];
    const match = pairs.find((option) => String(option.value) === selectValue.value);

    return match === undefined ? undefined : String(match.label);
});

function onSelectOpen(open: boolean): void {
    if (open) {
        asyncOptions.open();
    }
}

function onSelect(next: unknown): void {
    if (typeof next !== "string") {
        return;
    }

    commit(next === EMPTY ? null : next);
}

// ---- text input ----

const draft = ref<string>(String(value.value ?? ""));
const editing = ref(false);

// While the reader is not typing, the field mirrors the authoritative value,
// so a rollback or a server-corrected value shows through without extra wiring.
const inputValue = computed<string>(() => (editing.value ? draft.value : String(value.value ?? "")));

function onInput(event: Event): void {
    editing.value = true;
    draft.value = (event.target as HTMLInputElement).value;
}

/**
 * Commit on blur and on Enter, matching the verified v5 behaviour (its input is
 * bound with x-model.lazy, which fires on the native change event only). No
 * debounce: v5 has none on this path either.
 */
function onCommit(): void {
    if (!editing.value) {
        return;
    }

    editing.value = false;
    commit(draft.value);
}

/** Escape abandons an uncommitted edit. v5 offers no way out of a cell; this does. */
function onEscape(event: KeyboardEvent): void {
    editing.value = false;
    draft.value = String(value.value ?? "");
    revert();
    (event.target as HTMLInputElement).blur();
}

// An editable type the renderer does not know falls back to read-only text with
// a development warning, extending the ADR-0002 tolerant runtime exactly as the
// display types do (ADR-0024 D6).
const known = computed<boolean>(() => {
    const type = props.column.type;

    if (type === "toggle" || type === "select" || type === "text-input") {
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
      data-oriel-pending drives nothing visual on its own; it is the hook the
      browser suite asserts the pending state through, since a spinner inside a
      32px cell would be more noise than signal. The control dims and stops
      accepting input instead, which is the honest affordance.
    -->
    <template v-if="known && column.type === 'toggle'">
        <Switch
            :model-value="switchValue"
            :disabled="disabled || pending"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            :data-oriel-pending="pending || undefined"
            data-slot="table-edit-toggle"
            @update:model-value="commit($event)"
        />
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <template v-else-if="known && column.type === 'select'">
        <!-- No :modal="false" here, unlike the ADR-0015 action-group menu.
             reka's SelectContentImpl calls useHideOthers(content)
             unconditionally, with no prop gating it, so an open Select always
             sets aria-hidden on the rest of the page and axe's
             aria-hidden-focus fires whenever that region holds focusable
             elements. DropdownMenu exposes `modal`, which is why the same fix
             worked there and cannot work here. This is upstream and applies to
             the form Select identically; see the skipped open-select axe scan
             in the playground suite. -->
        <Select
            :model-value="selectValue"
            :disabled="disabled || pending"
            @update:model-value="onSelect($event)"
            @update:open="onSelectOpen($event)"
        >
            <SelectTrigger
                :aria-label="controlLabel"
                :aria-busy="pending || undefined"
                :data-oriel-pending="pending || undefined"
                data-slot="table-edit-select"
                size="sm"
                class="w-full min-w-0"
            >
                <SelectValue :placeholder="column.placeholder ?? ''">{{ selectedLabel ?? column.placeholder ?? "" }}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                <!-- The empty choice exists only when the column allows clearing. -->
                <SelectItem v-if="column.selectablePlaceholder !== false" :value="EMPTY">
                    {{ column.placeholder ?? "—" }}
                </SelectItem>
                <SelectItem v-for="option in selectOptions" :key="String(option.value)" :value="String(option.value)">
                    {{ String(option.label) }}
                </SelectItem>
                <!--
                  Two states a table-wide list never reaches. Neither is an
                  option: a plain <p> rather than a SelectItem, so nothing
                  focusable or selectable is announced for a row that has
                  nothing to offer, and the reader is told which of the two
                  they are looking at instead of an empty box.
                -->
                <p
                    v-if="optionsPending && selectOptions.length === 0"
                    class="text-muted-foreground px-2 py-1.5 text-sm"
                    data-slot="table-edit-select-loading"
                >
                    {{ optionsLoadingLabel }}
                </p>
                <p
                    v-else-if="selectOptions.length === 0"
                    class="text-muted-foreground px-2 py-1.5 text-sm"
                    data-slot="table-edit-select-empty"
                >
                    {{ optionsEmptyLabel }}
                </p>
            </SelectContent>
        </Select>
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <template v-else-if="known && column.type === 'text-input'">
        <Input
            :model-value="inputValue"
            :type="column.inputType ?? 'text'"
            :placeholder="column.placeholder"
            :disabled="disabled || pending"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            :data-oriel-pending="pending || undefined"
            data-slot="table-edit-input"
            class="h-8 min-w-0"
            @input="onInput"
            @blur="onCommit"
            @keydown.enter.prevent="onCommit"
            @keydown.escape.prevent="onEscape"
        />
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <span v-else>{{ value === null || value === undefined ? "" : String(value) }}</span>
</template>
