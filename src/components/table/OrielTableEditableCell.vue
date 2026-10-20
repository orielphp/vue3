<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComponentPublicInstance } from "vue";
import { toast } from "vue-sonner";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { switchThumbIcon, switchTrackStyle, type SwitchAppearance } from "@/lib/switchAppearance";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
    ComboboxAnchor,
    ComboboxContent,
    ComboboxInput,
    ComboboxItem,
    ComboboxRoot,
    useFilter,
} from "reka-ui";
import { ChevronDown } from "@lucide/vue";
import { cn } from "@/lib/utils";
import { useAsyncOptions } from "@/composables/orielAsyncOptions";
import { useOptionsCombobox } from "@/composables/orielOptionsCombobox";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { useCellEdit } from "@/composables/orielCellEdit";
import { orielErrorMessages } from "@/composables/orielErrors";
import type { CellEditEndpoint } from "@/composables/orielCellEdit";
import { resolveCellEditUrl } from "@/lib/cellEdit";
import type { CreatedOptionPair } from "@/lib/optionResults";
import {
    CREATED_OPTION_TOKEN_KEY,
    consumeOptionResults,
    mintCreatedOptionToken,
    registerOptionResult,
    unregisterOptionResult,
} from "@/lib/optionResults";
import type { OrielNode } from "@/protocol";
import { Button } from "@/components/ui/button";
import { Plus } from "@lucide/vue";
import { usePage } from "@inertiajs/vue3";
import { isDev } from "@/protocol";

/**
 * The editable presentations of a table cell. They reuse the vendored primitives (Switch, Select,
 * Input) rather than the Oriel field adapters, which are bound to useOrielField and a parent
 * form's state and error bag; a cell has neither and commits to its own endpoint on change. The
 * vendored controls are shared, so a switch in a cell and one in a form are the same switch.
 */

interface OptionPair {
    value: unknown;
    label: unknown;
    /** v5's `disableOptionWhen()`: listed, not pickable. Positive-only. */
    disabled?: boolean;
}

interface EditableColumn extends SwitchAppearance {
    key: string;
    label?: string;
    type?: string;
    editable?: CellEditEndpoint;
    options?: OptionPair[];
    /**
     * This column's options resolve per row, so the list is on the cell. Positive-only, since Vue
     * coerces an absent boolean prop to false.
     */
    optionsPerRecord?: boolean;
    /** The per-row options endpoint, carrying {key} where the row key goes. */
    optionsUrl?: string;
    /**
     * Swaps the listbox for a combobox with a filter input, v5's `searchableOptions()`.
     * Positive-only, like optionsPerRecord.
     */
    searchableOptions?: boolean;
    /** How long to wait before sending a term; absent means v5's 1000ms. */
    optionsSearchDebounce?: number;
    /**
     * The create-option modal: where it submits, its two words and its fields, which ride the prop
     * because a column has no slots.
     */
    createOption?: { url: string; label: string; heading: string; fields: OrielNode[] };
    placeholder?: string;
    selectablePlaceholder?: boolean;
    inputType?: string;
    /** A native `<select>`, v5's `native()`; the server sends it only when no search box wins. */
    native?: boolean;
    /** The side the dropdown opens on, v5's `position()`; set, it no longer flips. */
    position?: "top" | "bottom";
    /** v5's `wrapOptionLabels()`; only the opt-out travels, truncating labels to the trigger. */
    wrapOptionLabels?: boolean;
    /** v5's `optionsLimit()`: how many options are drawn at once, when declared. */
    optionsLimit?: number;
    /** v5's message strings, each overriding the table's word for one state. */
    optionsLoadingMessage?: string;
    noOptionsMessage?: string;
    noOptionsSearchResultsMessage?: string;
    optionsSearchingMessage?: string;
    /**
     * The author's raw bag for the control, v5's `extraInputAttributes()` on the text input,
     * checkbox and select columns. Bound ahead of the cell's own identity attributes
     * (`data-slot`, `data-oriel-pending`), so a bag cannot hide the pending state or the control's
     * slot from the code and tests that read them.
     */
    extraInputAttributes?: Record<string, unknown>;
}

/** A per-row select cell: the value, plus the option shape its mode uses. */
interface SelectCell {
    value?: unknown;
    options?: OptionPair[];
    selectedOptions?: OptionPair[];
}

const props = defineProps<{
    column: EditableColumn;
    /** The cell's structured `{ value }`. */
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

// The empty-option sentinel: reka's Select cannot carry an empty string as an item value, so "no
// value" rides this token and maps to null on the way out and in.
const EMPTY = "__oriel_empty__";

const endpoint = computed<CellEditEndpoint>(() => props.column.editable ?? { url: "" });

// A per-row disabled() puts the flag on the locked row's cell rather than the column.
const cellDisabled = computed<boolean>(() => typeof props.cell === "object" && props.cell !== null && (props.cell as { disabled?: unknown }).disabled === true);
const disabled = computed<boolean>(() => endpoint.value.disabled === true || endpoint.value.url === "" || cellDisabled.value);

function readValue(cell: unknown): unknown {
    return typeof cell === "object" && cell !== null && "value" in cell ? (cell as { value: unknown }).value : cell;
}

// The shared non-visit failure strings. expiredLabel stays a prop because it rides the table's own
// translations bag.
const errors = orielErrorMessages();

const { value, pending, commit, revert, serverCell } = useCellEdit<unknown>({
    endpoint: { ...endpoint.value, disabled: disabled.value },
    rowKey: props.rowKey,
    column: props.column.key,
    serverValue: () => readValue(props.cell),
    onFailure: ({ message, spokenByServer, expired, throttled }) => {
        // An expired session is not a rejected value: it never reached the application, so there
        // is nothing to correct in the cell and the only useful thing to say is reload.
        if (expired) {
            toast.error(props.expiredLabel);

            return;
        }

        // Nor is a throttled edit: the app has not looked at it yet, so waiting is the whole
        // instruction; nothing auto-retries.
        if (throttled) {
            toast.error(errors.throttled);

            return;
        }

        // The server's own Notification wins when it sent one; this fallback keeps a rejected edit
        // from being silent.
        if (spokenByServer) {
            return;
        }

        toast.error(props.failedLabel, { description: message });
    },
});

// Toggle.

const switchValue = computed<boolean>(() => value.value === true);
// A ToggleColumn's onIcon, offIcon, onColor and offColor, drawn as the form's toggle draws them.
const switchIcon = computed(() => switchThumbIcon(switchValue.value, props.column));
const switchStyle = computed(() => switchTrackStyle(switchValue.value, props.column));

// Select.

const selectValue = computed<string>(() => {
    const current = value.value;

    return current === null || current === undefined || current === "" ? EMPTY : String(current);
});

// Where a cell's options come from, in three modes the server chooses and this only reads:
//
//     table-wide   the column carries `options`, every row shares them
//     per-row      the cell carries its own `options`, resolved for that record
//     lazy         the column carries `optionsUrl` and the cell only the pair
//                  for the value it holds; the list arrives on first open
//
// The server re-derives its whitelist from the same declaration in every mode, so nothing here
// needs trusting for the edit to be safe.
const selectCell = computed<SelectCell>(() => {
    // The server's own cell wins once an edit has answered with one: a committed value can change
    // which options the row offers, and only the server knows the new set. Until then the rendered
    // cell is used, and a real navigation clears it.
    const cell = serverCell.value ?? props.cell;

    return typeof cell === "object" && cell !== null ? (cell as SelectCell) : {};
});

const lazyOptionsUrl = computed<string | undefined>(() => {
    const url = props.column.optionsUrl;

    // The same {key} substitution the edit endpoint uses: a per-row options url without the row
    // key would ask every row the same question, which is why the builder refuses one.
    return url === undefined || url === "" ? undefined : resolveCellEditUrl(url, props.rowKey);
});

const lazy = computed<boolean>(() => lazyOptionsUrl.value !== undefined);

// Searchable cells, v5's `searchableOptions()`. The combobox mode owns the filter input; the
// listbox mode has none, so its term stays empty, the debounce never runs, and its single
// unsearched fetch on open is the only request.
const searchable = computed<boolean>(() => props.column.searchableOptions === true);

// Two refs, because a table is a reading surface before an editing one. `comboText` is what the
// input holds; `optionsQuery` is what the search sends. A cell must name its value while
// untouched, and reka will not: its ComboboxInput re-runs `displayValue` only on a selection or a
// close, never at mount, so a one-ref cell renders blank until opened.
//
// Holding the label in the input means the closed text must not reach the endpoint, or every lazy
// cell would search for its own value as the table painted, the cost the lazy mode avoids. So the
// query mirrors the text only while the surface is open.
const comboText = ref("");
const optionsQuery = ref("");

const asyncOptions = useAsyncOptions({
    url: () => lazyOptionsUrl.value,
    query: optionsQuery,
    // A listbox keeps a zero debounce: its term is frozen empty, and waiting would delay the open
    // fetch. A combobox takes the column's debounce, defaulting to v5's 1000ms.
    debounceMs: () => (searchable.value ? (props.column.optionsSearchDebounce ?? 1000) : 0),
    lazy: () => lazy.value,
});

const selectOptions = computed<OptionPair[]>(() => {
    const served = lazy.value
        ? asyncOptions.results.value
        : ((props.column.optionsPerRecord === true ? selectCell.value.options : props.column.options) ?? []);

    const merged = [...served];

    for (const option of learned.value) {
        if (!merged.some((existing) => String(existing.value) === String(option.value))) {
            merged.push(option);
        }
    }

    return merged.map((option) => {
        const label = relabelled.value.get(String(option.value));

        return label === undefined ? option : { ...option, label };
    });
});

// The column's own words win over the table's, one state each. A search in flight says the
// loading word unless the column names its own.
const loadingLabel = computed<string>(() => props.column.optionsLoadingMessage ?? props.optionsLoadingLabel);
const emptyLabel = computed<string>(() => props.column.noOptionsMessage ?? props.optionsEmptyLabel);
const noResultsLabel = computed<string>(() => props.column.noOptionsSearchResultsMessage ?? props.optionsNoResultsLabel);
const searchingLabel = computed<string>(() => props.column.optionsSearchingMessage ?? loadingLabel.value);

// optionsLimit caps what is drawn, never what names the held value: selectedLabel reads the whole
// list.
function capped<T>(options: T[]): T[] {
    const limit = props.column.optionsLimit;

    return limit === undefined ? options : options.slice(0, limit);
}

const drawnOptions = computed<OptionPair[]>(() => capped(selectOptions.value));

// A truncated label needs a bounded list to truncate against, so the opt-out pins the listbox to
// the trigger's width; the combobox's list already is.
const truncatesLabels = computed<boolean>(() => props.column.wrapOptionLabels === false);

// The listbox overlays its trigger by default (reka's item-aligned); a side or a trigger-wide list
// needs the popper placement.
const listboxPopper = computed<boolean>(() => props.column.position !== undefined || truncatesLabels.value);

const native = computed<boolean>(() => props.column.native === true && !searchable.value);

// The native select has no sentinel: its empty option is the empty string.
const nativeValue = computed<string>(() => (selectValue.value === EMPTY ? "" : selectValue.value));

// A held value the list does not carry still needs an option to show as, or the native select
// would read blank.
const nativeHeldOutside = computed<boolean>(
    () => selectValue.value !== EMPTY && !selectOptions.value.some((option) => String(option.value) === selectValue.value),
);

function onNativeSelect(next: unknown): void {
    commit(next === "" || next === null || next === undefined ? null : String(next));
}

// Under the lazy mode the list is empty until asked for, which differs from a row offering
// nothing: only the second deserves the empty message, once the fetch settles.
const optionsPending = computed<boolean>(() => lazy.value && (asyncOptions.loading.value || !asyncOptions.active.value));

const selectedLabel = computed<string | undefined>(() => {
    const pairs = [...selectOptions.value, ...(selectCell.value.selectedOptions ?? [])];
    const match = pairs.find((option) => String(option.value) === selectValue.value);

    return match === undefined ? undefined : String(match.label);
});

// The listbox's open state is controlled for the create affordance: a dialog opened from inside an
// open reka Select would sit in the region the select just marked aria-hidden, so the select
// closes first and the modal opens after.
const selectOpen = ref(false);

function onSelectOpen(open: boolean): void {
    selectOpen.value = open;

    if (open) {
        asyncOptions.open();
    }
}

// The combobox mode. The decision logic is the shared useOptionsCombobox the form select and tags
// input use, over the same {value, label} pairs the listbox mode builds; only the presentation
// differs.

const { contains } = useFilter({ sensitivity: "base" });

const combo = useOptionsCombobox({
    options: () =>
        selectOptions.value.map((option) => ({
            value: String(option.value),
            label: String(option.label),
            ...(option.disabled === true ? { disabled: true } : {}),
        })),
    // A single select keeps its chosen option listed and marked, so the selected set is consulted
    // only for that marking.
    selectedValues: () => (selectValue.value === EMPTY ? [] : [selectValue.value]),
    query: optionsQuery,
    showWhenEmpty: () => true,
    contains,
    excludeSelected: () => false,
    asyncActive: () => asyncOptions.active.value,
});

// reka's ComboboxRoot owns the open state as the Select does above, for the same reason: the
// create affordance must not open a dialog from inside a surface that hid the page from assistive
// tech.
const comboOpen = ref(false);

function onComboOpen(open: boolean): void {
    comboOpen.value = open;

    if (open) {
        // Opening browses all of the row's options rather than those matching the label shown, as
        // the form select clears its seeded term.
        comboText.value = "";
        asyncOptions.open();

        return;
    }

    // Closing puts the value back on display; the typed term would otherwise filter the next open
    // and leave the cell naming a search instead of its value.
    comboText.value = selectedLabel.value ?? "";
}


// Browsing without typing: reka opens a combobox on input, not click, so this reuses the form
// select's native focus and click listeners on the input. A template ref rather than a document
// lookup, since useId() is unique per app instance, not per page.
const comboInputRef = ref<ComponentPublicInstance | null>(null);
let comboInputEl: HTMLElement | null = null;

function openCombo(): void {
    if (disabled.value || pending.value) {
        return;
    }

    onComboOpen(true);
}

// The whole anchor opens the list, so its chevron behaves like the listbox trigger's.
function openFromAnchor(): void {
    comboInputEl?.focus();
    openCombo();
}

// The label for a value reka hands back, used by displayValue on every reset: the list first, then
// the cell's seeded pair, then the raw value.
function labelForComboValue(value: unknown): string {
    if (value === null || value === undefined || value === "" || value === EMPTY) {
        return "";
    }

    const text = String(value);
    const listed = selectOptions.value.find((option) => String(option.value) === text);

    if (listed !== undefined) {
        return String(listed.label);
    }

    // selectedLabel names the value the cell holds now, so it answers for that value only; handing
    // it back for any other would label a freshly picked option with the one it replaced.
    return text === selectValue.value ? (selectedLabel.value ?? text) : text;
}
// Both watchers are created on mount rather than in setup: Vue evaluates a watch source
// immediately, and `selectedLabel` reaches into created-option state declared later in this file,
// which does not exist yet during setup. A cell that is not searchable returns first and creates
// neither.
onMounted(() => {
    if (!searchable.value) {
        return;
    }

    comboText.value = selectedLabel.value ?? "";

    // The query is the text only while open, so a closed cell showing its value never asks the
    // endpoint about it.
    watch([comboText, comboOpen], ([text, open]) => {
        optionsQuery.value = open ? text : "";
    });

    // The value at rest, kept current through an edit, a server-answered cell or a created option;
    // skipped while open, where the text belongs to whoever is typing.
    watch(selectedLabel, (label) => {
        if (!comboOpen.value) {
            comboText.value = label ?? "";
        }
    });

    comboInputEl = (comboInputRef.value?.$el as HTMLElement | undefined) ?? null;
    comboInputEl?.addEventListener("focus", openCombo);
});

onBeforeUnmount(() => {
    comboInputEl?.removeEventListener("focus", openCombo);
});

const drawnComboOptions = computed(() => capped(combo.filteredOptions.value));

const comboState = computed<"loading" | "searching" | "no-results" | "no-options" | "options">(() => {
    if (asyncOptions.active.value && asyncOptions.loading.value) {
        return optionsQuery.value.trim().length > 0 ? "searching" : "loading";
    }

    if (optionsPending.value && combo.filteredOptions.value.length === 0) {
        return "loading";
    }

    if (combo.filteredOptions.value.length > 0) {
        return "options";
    }

    // The two empty states are different facts: a term that matched nothing, or a row that offers
    // nothing.
    return optionsQuery.value.trim().length > 0 ? "no-results" : "no-options";
});


// The create-option surface, past v5.

const page = usePage<{ oriel?: { createdOptions?: unknown; updatedOptions?: unknown } }>();
const modals = useOrielModals();

// Options learned from the channel rather than the server's render, so a freshly created value has
// something to render as.
const learned = ref<OptionPair[]>([]);
const relabelled = ref(new Map<unknown, unknown>());

let pendingToken: string | undefined;

function releaseToken(): void {
    if (pendingToken !== undefined) {
        unregisterOptionResult(pendingToken);
        pendingToken = undefined;
    }
}

/**
 * A created pair joins the list and is then committed through the cell's endpoint, which makes it
 * an edit. The per-row whitelist still governs it: if the app created something this row does not
 * offer, the commit is refused and the cell rolls back, rather than showing a value that looks
 * saved.
 */
function applyCreated(pair: CreatedOptionPair): void {
    pendingToken = undefined;

    if (!learned.value.some((option) => String(option.value) === String(pair.value))) {
        learned.value = [...learned.value, { value: pair.value, label: pair.label }];
    }

    commit(pair.value);
}

/**
 * An edited pair replaces a label in place and does not re-commit: the value has not changed, so
 * there is nothing to write. Registered beside the create handler for one token, because the key
 * the pair arrives on is the instruction.
 */
function applyUpdated(pair: CreatedOptionPair): void {
    pendingToken = undefined;
    relabelled.value = new Map(relabelled.value).set(String(pair.value), pair.label);
}

async function startCreate(): Promise<void> {
    const chrome = props.column.createOption;

    if (chrome === undefined || disabled.value || pending.value) {
        return;
    }

    // Close first, then open; see selectOpen.
    selectOpen.value = false;
    await nextTick();

    releaseToken();

    const token = mintCreatedOptionToken();

    pendingToken = token;
    registerOptionResult(token, { created: applyCreated, updated: applyUpdated });

    const node: OrielNode = {
        type: "action",
        props: {
            label: chrome.label,
            // The row key is substituted here too, so a create can post to a row-scoped
            // collection.
            action: resolveCellEditUrl(chrome.url, props.rowKey),
            method: "post",
            modal: { heading: chrome.heading, submitLabel: chrome.label },
        },
        children: chrome.fields,
    };

    modals.open(node, resolvePrefillUrl(node), undefined, { [CREATED_OPTION_TOKEN_KEY]: token });
}

watch(
    () => page?.props?.oriel?.createdOptions,
    (arrivals) => consumeOptionResults(arrivals, "created"),
    { immediate: true },
);

watch(
    () => page?.props?.oriel?.updatedOptions,
    (arrivals) => consumeOptionResults(arrivals, "updated"),
    { immediate: true },
);

onBeforeUnmount(releaseToken);

function onSelect(next: unknown): void {
    if (typeof next !== "string") {
        return;
    }

    commit(next === EMPTY ? null : next);
}

// Text input.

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
    commit(draft.value);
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
            @update:model-value="commit($event)"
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
            v-bind="column.extraInputAttributes"
            :disabled="disabled || pending"
            :data-oriel-pending="pending || undefined"
            data-slot="table-edit-checkbox"
            @update:model-value="commit($event === true)"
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
        <div class="flex min-w-0 items-center gap-1">
        <!--
          The combobox mode. reka's ComboboxContentImpl calls useHideOthers(parentElement) rather
          than useHideOthers(content), so it hides nothing and this surface scans clean with the
          ordinary axe assertion, unlike the Select beside it; assertOpenOverlayAccessible()
          refuses to run here. The filter input lives in the anchor, never the content, keeping
          the listbox owning only options.
        -->
        <ComboboxRoot
            v-if="searchable"
            :model-value="selectValue"
            :open="comboOpen"
            :ignore-filter="true"
            :disabled="disabled || pending"
            class="relative min-w-0 flex-1"
            data-slot="table-edit-select-combobox"
            @update:model-value="onSelect($event)"
            @update:open="onComboOpen($event)"
        >
            <ComboboxAnchor
                :class="
                    cn(
                        'flex h-8 w-full min-w-0 items-center gap-1 rounded-md border border-input bg-transparent px-2 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none',
                        'focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
                        (disabled || pending) && 'cursor-not-allowed opacity-50',
                    )
                "
                @click="openFromAnchor"
            >
                <!--
                  Both bindings, each covering what the other cannot: `v-model` puts the value on
                  display at mount, which reka never does, and `display-value` survives a
                  selection, since reka's resetSearchTerm rewrites the input on every pick and
                  close and without displayValue writes the stringified model, the raw id.
                -->
                <ComboboxInput
                    ref="comboInputRef"
                    v-model="comboText"
                    :display-value="(value: unknown) => labelForComboValue(value)"
                    :placeholder="column.placeholder ?? ''"
                    :aria-label="controlLabel"
                    :aria-busy="pending || undefined"
                    v-bind="column.extraInputAttributes"
                    :disabled="disabled || pending"
                    :data-oriel-pending="pending || undefined"
                    data-slot="table-edit-select-search"
                    class="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                />
                <!-- Decorative: the accessible name and state live on the input. -->
                <ChevronDown class="size-3.5 shrink-0 text-foreground/60" aria-hidden="true" />
            </ComboboxAnchor>

            <!--
              Mounted unconditionally, as in the form select: reka assigns contentId at
              ComboboxContent setup and the input reads it non-reactively for aria-controls, so a
              v-if would leave that attribute empty, an axe critical.
            -->
            <ComboboxContent
                position="popper"
                :side="column.position ?? 'bottom'"
                :avoid-collisions="column.position === undefined"
                :side-offset="4"
                :aria-label="controlLabel"
                tabindex="0"
                data-slot="table-edit-select-listbox"
                :class="
                    cn(
                        'z-50 mt-1 max-h-64 w-(--reka-combobox-trigger-width) max-w-(--reka-combobox-content-available-width) overflow-y-auto p-1',
                        'rounded-md border bg-popover text-popover-foreground shadow-md',
                    )
                "
            >
                <!--
                  A status line is the listbox's only child when the list is empty, and a listbox
                  may own only options and groups, so each takes role="option" with aria-disabled,
                  as in the form select.
                -->
                <div
                    v-if="comboState === 'loading'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-slot="table-edit-select-loading"
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ loadingLabel }}
                </div>
                <div
                    v-else-if="comboState === 'searching'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-slot="table-edit-select-searching"
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ searchingLabel }}
                </div>
                <div
                    v-else-if="comboState === 'no-results'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-slot="table-edit-select-no-results"
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ noResultsLabel }}
                </div>
                <div
                    v-else-if="comboState === 'no-options'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-slot="table-edit-select-empty"
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ emptyLabel }}
                </div>

                <!--
                  The empty choice exists only when the column allows clearing, carrying the same
                  sentinel as the listbox mode: reka refuses an empty-string item value, reserving
                  "" for the cleared model, so without it clearing cannot be offered. The model,
                  the commit and the list then share one vocabulary.

                  It is not gated on there being candidates: clearing is not a search result, and
                  a row offering nothing to pick can still be emptied. comboState concerns
                  candidates alone, and its status line sits beside this item.
                -->
                <ComboboxItem
                    v-if="column.selectablePlaceholder !== false"
                    :value="EMPTY"
                    data-slot="table-edit-select-option"
                    class="relative flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:font-medium"
                >
                    {{ column.placeholder ?? "—" }}
                </ComboboxItem>
                <ComboboxItem
                    v-for="option in drawnComboOptions"
                    :key="String(option.value)"
                    :value="String(option.value)"
                    :disabled="option.disabled === true"
                    :data-slot="`table-edit-select-option`"
                    :data-oriel-option="String(option.value)"
                    class="relative flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:font-medium data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                >
                    <span :class="truncatesLabels ? 'min-w-0 truncate' : undefined" data-slot="table-edit-select-option-label">{{ option.label }}</span>
                </ComboboxItem>
            </ComboboxContent>
        </ComboboxRoot>

        <!--
          No :modal="false" here: reka's SelectContentImpl calls useHideOthers(content)
          unconditionally, so an open Select always sets aria-hidden on the rest of the page and
          axe's aria-hidden-focus fires wherever that region holds focusable elements.
          DropdownMenu exposes `modal`, which is why the fix works there and not here. This is
          upstream and applies to the form Select too; see the skipped open-select axe scan in the
          playground suite.
        -->
        <!--
          The native mode, v5's `native()`: the browser's own select and list. The vendored
          wrapper binds the attrs onto the <select> itself, so the accessible name lands on the
          control. w-auto replaces the vendored w-full, which inside the wrapper's w-fit resolves
          to nothing and let a squeezed table column crush the select below its widest option.
        -->
        <NativeSelect
            v-else-if="native"
            :model-value="nativeValue"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            v-bind="column.extraInputAttributes"
            :disabled="disabled || pending"
            :data-oriel-pending="pending || undefined"
            size="sm"
            class="w-auto"
            @update:model-value="onNativeSelect($event)"
        >
            <NativeSelectOption v-if="column.selectablePlaceholder !== false" value="">
                {{ column.placeholder ?? "—" }}
            </NativeSelectOption>
            <NativeSelectOption v-if="nativeHeldOutside" :value="selectValue" disabled>
                {{ selectedLabel ?? selectValue }}
            </NativeSelectOption>
            <NativeSelectOption
                v-for="option in selectOptions"
                :key="String(option.value)"
                :value="String(option.value)"
                :disabled="option.disabled === true"
            >
                {{ String(option.label) }}
            </NativeSelectOption>
        </NativeSelect>

        <Select
            v-else
            :model-value="selectValue"
            :open="selectOpen"
            :disabled="disabled || pending"
            @update:model-value="onSelect($event)"
            @update:open="onSelectOpen($event)"
        >
            <SelectTrigger
                :aria-label="controlLabel"
                :aria-busy="pending || undefined"
                v-bind="column.extraInputAttributes"
                :data-oriel-pending="pending || undefined"
                data-slot="table-edit-select"
                size="sm"
                class="w-full min-w-0"
            >
                <SelectValue :placeholder="column.placeholder ?? ''">{{ selectedLabel ?? column.placeholder ?? "" }}</SelectValue>
            </SelectTrigger>
            <SelectContent
                :position="listboxPopper ? 'popper' : undefined"
                :side="column.position"
                :avoid-collisions="column.position === undefined"
                :class="truncatesLabels ? 'w-(--reka-select-trigger-width)' : undefined"
                data-slot="table-edit-select-content"
            >
                <!-- The empty choice exists only when the column allows clearing. -->
                <SelectItem v-if="column.selectablePlaceholder !== false" :value="EMPTY">
                    {{ column.placeholder ?? "—" }}
                </SelectItem>
                <SelectItem
                    v-for="option in drawnOptions"
                    :key="String(option.value)"
                    :value="String(option.value)"
                    :disabled="option.disabled === true"
                    :class="truncatesLabels ? '*:[span]:last:min-w-0' : undefined"
                    :data-oriel-option="String(option.value)"
                >
                    <span :class="truncatesLabels ? 'min-w-0 truncate' : undefined" data-slot="table-edit-select-option-label">{{ String(option.label) }}</span>
                </SelectItem>
                <!--
                  Two states a table-wide list never reaches. Neither is an option, so a plain <p>
                  rather than a SelectItem: nothing focusable or selectable is announced for a row
                  offering nothing, and the reader is told which state they see.
                -->
                <p
                    v-if="optionsPending && selectOptions.length === 0"
                    class="text-muted-foreground px-2 py-1.5 text-sm"
                    data-slot="table-edit-select-loading"
                >
                    {{ loadingLabel }}
                </p>
                <p
                    v-else-if="selectOptions.length === 0"
                    class="text-muted-foreground px-2 py-1.5 text-sm"
                    data-slot="table-edit-select-empty"
                >
                    {{ emptyLabel }}
                </p>
            </SelectContent>
        </Select>
            <!--
              A real <button> with a real accessible name rather than a bare icon, as the
              DatePicker trigger has.
            -->
            <Button
                v-if="column.createOption"
                type="button"
                variant="outline"
                size="icon"
                class="size-8 shrink-0"
                :disabled="disabled || pending"
                :aria-label="column.createOption.label"
                data-slot="table-edit-select-create"
                @click="startCreate()"
            >
                <Plus class="size-3.5" aria-hidden="true" />
            </Button>
        </div>
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <template v-else-if="known && column.type === 'text-input'">
        <Input
            :model-value="inputValue"
            :type="column.inputType ?? 'text'"
            :placeholder="column.placeholder"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            v-bind="column.extraInputAttributes"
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
