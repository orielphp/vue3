<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComponentPublicInstance } from "vue";
import { toast } from "vue-sonner";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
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
    /**
     * Swaps the listbox for a combobox with a filter input (v5's
     * `searchableOptions()`). Positive-only, like optionsPerRecord above.
     */
    searchableOptions?: boolean;
    /** How long to wait before sending a term; absent means v5's own 1000ms. */
    optionsSearchDebounce?: number;
    /**
     * The ADR-0061 D5 create-option modal: where it submits, its two words, and
     * the fields, which ride the prop rather than a slot because a column has
     * none.
     */
    createOption?: { url: string; label: string; heading: string; fields: OrielNode[] };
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
    /**
     * The searchable cell's third state: a term that matched nothing, which the
     * listbox modes cannot reach and which is not the same fact as a row that
     * offers nothing.
     */
    optionsNoResultsLabel: string;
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

const { value, pending, commit, revert, serverCell } = useCellEdit<unknown>({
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
    // The server's own cell wins once an edit has answered with one: a committed
    // value can change WHICH OPTIONS THE ROW OFFERS, and only the server knows
    // the new set. Falls back to the rendered cell until then, and a real
    // navigation clears it inside the composable.
    const cell = serverCell.value ?? props.cell;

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

// SEARCHABLE CELLS (v5's `searchableOptions()`). The combobox mode owns the
// filter input; the listbox mode has none, so its term stays empty and the
// composable's debounce never runs, which is what makes its single unsearched
// fetch on open the only path that surface takes.
const searchable = computed<boolean>(() => props.column.searchableOptions === true);

// TWO REFS, AND THE REASON IS A TABLE RATHER THAN A PREFERENCE.
//
// `comboText` is what the input HOLDS; `optionsQuery` is what the search SENDS.
// They are not the same thing here, because a table is a reading surface before
// it is an editing one: a cell must name the value it holds while nobody is
// touching it, and reka will not do that on its own. Its ComboboxInput re-runs
// `displayValue` only from `resetSearchTerm`, which fires on a selection or a
// close and never at mount, so a one-ref cell renders blank on every row until
// the reader opens it. That is fine for a form field, where the label sits
// beside the control, and wrong for a column whose whole job is to be read.
//
// Holding the label in the input then means the closed text must NOT reach the
// endpoint, or every lazy cell would fire a search for its own current value the
// moment the table painted, which is exactly the cost the lazy mode exists to
// avoid. So the query mirrors the text only while the surface is open.
const comboText = ref("");
const optionsQuery = ref("");

const asyncOptions = useAsyncOptions({
    url: () => lazyOptionsUrl.value,
    query: optionsQuery,
    // A listbox keeps the zero it has always had: with a frozen empty term there
    // is nothing to wait for, and waiting would delay the open fetch. A combobox
    // takes the column's own debounce, defaulting to v5's 1000ms.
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

        return label === undefined ? option : { value: option.value, label };
    });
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

// The listbox's open state is CONTROLLED here, which the create affordance needs:
// a dialog opened from inside an open reka Select would sit inside the region that
// select has just marked aria-hidden, so the select closes first and the modal
// opens after it.
const selectOpen = ref(false);

function onSelectOpen(open: boolean): void {
    selectOpen.value = open;

    if (open) {
        asyncOptions.open();
    }
}

// ---- the combobox mode (searchableOptions) ----
//
// The decision logic is the SHARED one (ADR-0031 D4): the same
// useOptionsCombobox the form select and the tags input consume, over the same
// {value, label} pairs the listbox mode above already builds. Only the
// presentation differs, which is why nothing here re-implements filtering or
// async precedence.

const { contains } = useFilter({ sensitivity: "base" });

const combo = useOptionsCombobox({
    options: () =>
        selectOptions.value.map((option) => ({ value: String(option.value), label: String(option.label) })),
    // A single select keeps its chosen option listed and marked, so the selected
    // set is only ever consulted for that marking.
    selectedValues: () => (selectValue.value === EMPTY ? [] : [selectValue.value]),
    query: optionsQuery,
    showWhenEmpty: () => true,
    contains,
    excludeSelected: () => false,
    asyncActive: () => asyncOptions.active.value,
});

// reka's ComboboxRoot owns the open state the same way the Select does above, and
// for the same reason: the create affordance must not open a dialog from inside a
// surface that has just hidden the page from assistive tech.
const comboOpen = ref(false);

function onComboOpen(open: boolean): void {
    comboOpen.value = open;

    if (open) {
        // Opening browses ALL of the row's options rather than the ones matching
        // the label already shown, which is the same choice the form select makes
        // when it clears its seeded term.
        comboText.value = "";
        asyncOptions.open();

        return;
    }

    // Closing puts the value back on display. Leaving the typed term behind would
    // both filter the next open to whatever was typed into the last one and leave
    // the cell naming a search instead of its value.
    comboText.value = selectedLabel.value ?? "";
}


// BROWSING WITHOUT TYPING. reka opens a combobox on input, not on click, so a
// reader who wants to see what a cell offers would have to type first. The form
// select solved this with native focus and click listeners on the input, and this
// reuses that rather than inventing a second answer; the ref is a template ref
// rather than a document lookup for the reason recorded there, which is that
// useId() is unique per app instance and not per page.
const comboInputRef = ref<ComponentPublicInstance | null>(null);
let comboInputEl: HTMLElement | null = null;

function openCombo(): void {
    if (disabled.value || pending.value) {
        return;
    }

    onComboOpen(true);
}

// The whole anchor opens the list, so its chevron behaves like the listbox
// trigger's own.
function openFromAnchor(): void {
    comboInputEl?.focus();
    openCombo();
}

// The label for a value reka hands back, used by displayValue on every reset. It
// prefers the list, then the cell's own seeded pair, and falls back to the raw
// value, which is the ADR-0031 D5 honest fallback unchanged by the presentation.
function labelForComboValue(value: unknown): string {
    if (value === null || value === undefined || value === "" || value === EMPTY) {
        return "";
    }

    const text = String(value);
    const listed = selectOptions.value.find((option) => String(option.value) === text);

    if (listed !== undefined) {
        return String(listed.label);
    }

    // selectedLabel names the value the cell CURRENTLY holds, so it is only an
    // answer for that one value. Handing it back for any unexplained value would
    // label a freshly picked option with the label of the one it replaced, which
    // is worse than showing the raw value and harder to notice.
    return text === selectValue.value ? (selectedLabel.value ?? text) : text;
}
// BOTH WATCHERS ARE CREATED ON MOUNT rather than during setup, and that is a
// hazard rather than a style choice: Vue evaluates a watch source immediately to
// collect its dependencies, `selectedLabel` reaches into the created-option state
// declared further down this file, and reading it during setup therefore touches
// a binding that does not exist yet. Registering them here also means a cell that
// is not searchable creates neither, since this hook returns first.
onMounted(() => {
    if (!searchable.value) {
        return;
    }

    comboText.value = selectedLabel.value ?? "";

    // The query is the text only while the surface is open, so a closed cell that
    // is merely SHOWING its value never asks the endpoint about it.
    watch([comboText, comboOpen], ([text, open]) => {
        optionsQuery.value = open ? text : "";
    });

    // The value at rest, kept current through an edit, a server-answered cell, or
    // a freshly created option. Skipped while open, where the text belongs to
    // whoever is typing.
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

const comboState = computed<"loading" | "no-results" | "no-options" | "options">(() => {
    if (asyncOptions.active.value && asyncOptions.loading.value) {
        return "loading";
    }

    if (optionsPending.value && combo.filteredOptions.value.length === 0) {
        return "loading";
    }

    if (combo.filteredOptions.value.length > 0) {
        return "options";
    }

    // The two empty states are different facts and the reader has earned the
    // right one: a term that matched nothing, or a row that offers nothing.
    return optionsQuery.value.trim().length > 0 ? "no-results" : "no-options";
});


// ---- the create-option surface (ADR-0061 D5), past v5 ----

const page = usePage<{ oriel?: { createdOptions?: unknown; updatedOptions?: unknown } }>();
const modals = useOrielModals();

// Options this cell learned from the channel rather than from the server's render:
// they join the list so the freshly created value has something to render as.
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
 * A created pair joins the list and is then COMMITTED through the cell's own
 * endpoint, which is what makes it an edit rather than a local decoration. The
 * per-row whitelist still governs it: if the app created something this row does
 * not offer, the commit is refused and the cell rolls back, which is the honest
 * outcome rather than a value that looks saved.
 */
function applyCreated(pair: CreatedOptionPair): void {
    pendingToken = undefined;

    if (!learned.value.some((option) => String(option.value) === String(pair.value))) {
        learned.value = [...learned.value, { value: pair.value, label: pair.label }];
    }

    commit(pair.value);
}

/**
 * An edited pair REPLACES a label in place and does not re-commit (ADR-0053 D2):
 * the value identifies which option was edited and has not changed, so there is
 * nothing to write. Registered beside the create handler for one token because the
 * KEY the pair arrives on is the instruction, not the modal that was opened.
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

    // Close first, then open: see selectOpen above.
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
            // The row key is substituted here too, so a create can post to a
            // row-scoped collection.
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
      data-oriel-pending drives nothing visual on its own; it is the hook the
      browser suite asserts the pending state through, since a spinner inside a
      32px cell would be more noise than signal. The control dims and stops
      accepting input instead, which is the honest affordance.
    -->
    <template v-if="known && column.type === 'toggle'">
        <Switch
            :model-value="switchValue"
            :name="column.editable?.name"
            :disabled="disabled || pending"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            :data-oriel-pending="pending || undefined"
            data-slot="table-edit-toggle"
            @update:model-value="commit($event)"
        />
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <!--
      ADR-0094. The SAME cell shape and the same commit as the toggle above;
      what differs is the drawn control, which is the whole reason the row was
      held open rather than refused on the capability. reka's CheckboxRoot
      announces `role="checkbox"` and leaves Enter a documented no-op, where the
      switch announces `role="switch"` and toggles on Enter.
    -->
    <template v-else-if="known && column.type === 'checkbox'">
        <Checkbox
            :model-value="switchValue"
            :name="column.editable?.name"
            :disabled="disabled || pending"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
            :data-oriel-pending="pending || undefined"
            data-slot="table-edit-checkbox"
            @update:model-value="commit($event === true)"
        />
        <span v-if="pending" class="sr-only">{{ savingLabel }}</span>
    </template>

    <template v-else-if="known && column.type === 'select'">
        <!--
          The cell's controls sit in one row: the select, and, when the column
          declares one, the create affordance.

          THE AFFORDANCE IS OUTSIDE THE LISTBOX, and that is not a layout
          preference. Rendering it inside SelectContent put a <button> inside
          reka's role="listbox", which axe reports as a CRITICAL
          aria-required-children violation: a listbox's children must be options.
          Measuring the open cell is what found it. Outside, it is also reachable
          without scrolling past every option, which the vendored SelectContent
          would have required since it renders its slot inside reka's scroll
          viewport.

          This is the same shape OrielSelect uses for the form field, so one
          vocabulary serves both surfaces.
        -->
        <div class="flex min-w-0 items-center gap-1">
        <!--
          THE COMBOBOX MODE (searchableOptions). reka's ComboboxContentImpl calls
          useHideOthers(parentElement) rather than useHideOthers(content), so it
          suppresses nothing and this surface scans clean with the ORDINARY axe
          assertion, unlike the Select beside it. The playground suite must not
          reach for assertOpenOverlayAccessible() here: that helper refuses to run
          where there is nothing to exclude.

          The filter input lives in the ANCHOR, never inside the content, which is
          what keeps the listbox owning only options. That is the same
          aria-required-children line the create affordance below already walks
          for the same reason, and it is why a search box could not simply be
          dropped into SelectContent.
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
                  BOTH bindings, and each covers what the other cannot.
                  `v-model` is how the cell puts the value on display at mount,
                  which reka never does on its own. `display-value` is how it
                  survives a SELECTION: reka's resetSearchTerm rewrites the input
                  on every pick and close, and with no displayValue it writes the
                  stringified model, so a cell that only bound v-model showed the
                  raw id the moment a reader chose something.
                -->
                <ComboboxInput
                    ref="comboInputRef"
                    v-model="comboText"
                    :display-value="(value: unknown) => labelForComboValue(value)"
                    :placeholder="column.placeholder ?? ''"
                    :disabled="disabled || pending"
                    :aria-label="controlLabel"
                    :aria-busy="pending || undefined"
                    :data-oriel-pending="pending || undefined"
                    data-slot="table-edit-select-search"
                    class="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                />
                <!-- Decorative: the accessible name and state live on the input. -->
                <ChevronDown class="size-3.5 shrink-0 text-foreground/60" aria-hidden="true" />
            </ComboboxAnchor>

            <!-- Mounted unconditionally, per the form select's own note: reka
            assigns contentId at ComboboxContent setup and the input reads it
            non-reactively for aria-controls, so a v-if here would leave that
            attribute empty, which axe reports at critical. -->
            <ComboboxContent
                position="popper"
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
                <!-- A status line is the listbox's only child when the list is
                empty, and a listbox may own options and groups alone, so each one
                takes role="option" with aria-disabled rather than a plain div.
                Same pattern, same reason, as the form select's. -->
                <div
                    v-if="comboState === 'loading'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-slot="table-edit-select-loading"
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ optionsLoadingLabel }}
                </div>
                <div
                    v-else-if="comboState === 'no-results'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-slot="table-edit-select-no-results"
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ optionsNoResultsLabel }}
                </div>
                <div
                    v-else-if="comboState === 'no-options'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-slot="table-edit-select-empty"
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ optionsEmptyLabel }}
                </div>

                <!-- The empty choice exists only when the column allows clearing,
                exactly as in the listbox mode, and it carries the SAME sentinel.
                reka refuses an empty-string item value outright, because it
                reserves "" for the cleared model, so the sentinel is not a
                convenience here: without it there is no way to offer clearing as
                a choice at all. Carrying it through means the model, the commit
                and the list all speak one vocabulary and nothing is mapped at a
                boundary where it could drift.

                IT IS NOT GATED ON THERE BEING CANDIDATES, and that is deliberate
                rather than incidental. Clearing a value is not a search result: a
                row that offers nothing to pick can still be emptied, and the
                listbox mode beside this one has always said so. Gating it on the
                list state would have made "this row has no candidates" silently
                mean "this row cannot be cleared", which no author asked for.
                comboState is therefore about CANDIDATES alone, and its status line
                sits beside this item rather than instead of it. -->
                <ComboboxItem
                    v-if="column.selectablePlaceholder !== false"
                    :value="EMPTY"
                    data-slot="table-edit-select-option"
                    class="relative flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:font-medium"
                >
                    {{ column.placeholder ?? "—" }}
                </ComboboxItem>
                <ComboboxItem
                    v-for="option in combo.filteredOptions.value"
                    :key="String(option.value)"
                    :value="String(option.value)"
                    :data-slot="`table-edit-select-option`"
                    :data-oriel-option="String(option.value)"
                    class="relative flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:font-medium"
                >
                    {{ option.label }}
                </ComboboxItem>
            </ComboboxContent>
        </ComboboxRoot>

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
            <!--
              A real <button> with a real accessible name rather than a bare
              icon, which is the parity-is-the-floor line the DatePicker trigger
              already walks.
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
            :disabled="disabled || pending"
            :aria-label="controlLabel"
            :aria-busy="pending || undefined"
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
