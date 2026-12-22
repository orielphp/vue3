<script lang="ts">
// The create-option form is authored as this node's own children, so the adapter needs the raw
// node to hand that subtree to the modal it opens.
export default {
    orielReceivesNode: true,
};

/**
 * A wire option pair, exported because the emitted declaration references it: a local interface
 * makes `vite build`'s dts pass report TS4025 while still exiting zero.
 */
export interface SelectOption {
    value: string | number | bigint;
    label: string;
    /** disableOptionWhen(): listed but not pickable. Positive-only. */
    disabled?: boolean;
}

/**
 * One option modal's chrome. `submitLabel` and `width` are optional, Oriel-only setters: the
 * create modal's submit label falls back to its own label, and an undeclared width takes
 * OrielModal's default as an Action's does. Exported for SelectOption's reason.
 */
export interface OptionModalChrome {
    url: string;
    label: string;
    heading: string;
    submitLabel?: string;
    width?: string;
    // Present only on a multiple() select's create modal, v5's gate: a single select replaces
    // rather than appends, so a second create there would discard the first.
    createAnotherLabel?: string;
}
</script>

<script setup lang="ts">
import { isQuietFocus } from "@/lib/quietFocus";
import {
    ComboboxAnchor,
    ComboboxContent,
    ComboboxInput,
    ComboboxItem,
    ComboboxRoot,
    useFilter,
} from "reka-ui";
import { ChevronDown, Pencil, Plus, X } from "@lucide/vue";
import type { ComponentPublicInstance } from "vue";
import { computed, inject, ref, useId, watch } from "vue";
import { frameProps, type OrielAffixProps, type OrielFieldProps } from "@/lib/fieldProps";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import OrielTableSelect from "@/components/select/OrielTableSelect.vue";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { tolerantPairs, useAsyncOptions } from "@/composables/orielAsyncOptions";
import { orielErrorMessages } from "@/composables/orielErrors";
import { useOrielCreatedOptionChannel } from "@/composables/orielCreatedOptionChannel";
import { useOptionsCombobox, type ComboOption } from "@/composables/orielOptionsCombobox";
import { orielFormKey, useOrielField } from "@/composables/orielForm";
import { sendJson } from "@/lib/nonVisit";
import { usePage } from "@inertiajs/vue3";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import type { CreatedOptionPair } from "@/lib/optionResults";
import { CREATED_OPTION_TOKEN_KEY } from "@/lib/optionResults";
import { cn } from "@/lib/utils";
import { orielShared } from "@/lib/orielShared";
import type { OrielNode } from "@/protocol";

// The select adapter. Three presentations share one wire node: the plain listbox, a combobox with
// a filter input under searchable() or optionsUrl, and a chips combobox under multiple() (array
// state, suggestion-only: Enter commits only reka's highlighted option, and Backspace on an empty
// query removes the last chip). Static options filter client side; an optionsUrl serves typed
// queries through useAsyncOptions (debounced, min one character, read-only). selectedOptions
// carries the current value's pair when the options miss it, so a prefilled form renders its label
// with no fetch; an unresolvable value falls back to its raw string.
const props = withDefaults(defineProps<OrielFieldProps & OrielAffixProps & {
    placeholder?: string;
    options?: SelectOption[];
    selectedOptions?: SelectOption[];
    default?: string | number | bigint | Array<string | number | bigint>;
    multiple?: boolean;
    searchable?: boolean;
    optionsUrl?: string;
    /** A select in a repeater item or builder block: its options requests POST the form state. */
    optionsPost?: boolean;
    tablePost?: string;
    lazyOptions?: boolean;
    searchDebounce?: number;
    translations?: { search_prompt?: string; loading?: string; no_results?: string; no_options?: string; remove?: string };
    // The two option-form chrome objects. The forms ride the node's `create-option` and
    // `edit-option` slots, which is why this adapter takes the raw node.
    createOption?: OptionModalChrome;
    editOption?: OptionModalChrome;
    // A ModalTableSelect's value badge, drawn in its collapsed state.
    badge?: boolean;
    badgeColor?: string;
    /** v5's selectablePlaceholder(); only false arrives, which hides the clear button. */
    selectablePlaceholder?: boolean;
    node?: OrielNode;}>(), { selectablePlaceholder: true });

const id = useId();

// v5's default placeholder and its clear button's name, shared once by core; a disabled select
// shows no placeholder, as v5's does.
const sharedForms = orielShared(usePage() as { props?: Record<string, unknown> } | undefined)?.forms;
const shownPlaceholder = computed(() => props.placeholder ?? (props.disabled ? undefined : (sharedForms?.selectPlaceholder ?? "Select an option")));
const clearLabel = sharedForms?.selectClear ?? "Clear selection";

const combobox = computed(() => (props.multiple ?? false) || (props.searchable ?? false) || props.optionsUrl !== undefined);

// A ModalTableSelect: the select action in its slot opens a table, and the field draws no list.
const selectAction = computed<OrielNode | undefined>(() => props.node?.slots?.["select-action"]?.[0]);

const fallback = props.multiple ? (Array.isArray(props.default) ? props.default : []) : (props.default ?? "");
const { model, error, errors, validate } = useOrielField<unknown>(() => props.name, fallback);
const hasError = computed(() => errors.value.length > 0);

const values = computed<Array<string | number | bigint>>(() => {
    if (props.multiple) {
        return Array.isArray(model.value) ? (model.value as Array<string | number | bigint>) : [];
    }

    return model.value === "" || model.value === undefined || model.value === null ? [] : [model.value as string | number | bigint];
});

function commitModel(value: unknown): void {
    model.value = value;

    if (props.live) {
        validate();
    }
}


// Reka's SelectRoot shows the placeholder only with no value, but form state uses "" for no
// selection, so "" maps to undefined for the control and back to "" for the form, keeping a
// required, unselected field empty.
const selected = computed<string | number | bigint | undefined>({
    get: () => (model.value === "" || model.value === undefined || model.value === null ? undefined : (model.value as string | number | bigint)),
    set: (value) => {
        model.value = value ?? "";
    },
});


const query = ref("");
const { contains } = useFilter({ sensitivity: "base" });

// Options created through this field during this visit, kept beside the wire's options so a
// re-render bringing fresh options cannot drop a pair the reader just made; a redirect that brings
// it back is deduplicated by value below.
const created = ref<SelectOption[]>([]);

// Labels edited through this field during this visit. They cannot go into `created`, since the
// edited option is usually the wire's own and props are not ours to mutate, so the new label rides
// an overrides map applied where the lists are composed, covering wire, created and async options
// alike.
const editedLabels = ref(new Map<string | number | bigint, string>());

/**
 * Bumped when an edit changes a label, and used to key the control so it remounts. The narrowest
 * fix there is: both presentations cache the rendered label and neither re-derives it from a label
 * change. reka's `SelectItem` captures its `textValue` once at mount, and its `ComboboxInput`
 * re-runs `displayValue` only on a selection or a close; an edit leaves the value unchanged, so
 * nothing they listen to moves. v5 has the same problem and re-reads the label with a second RPC.
 *
 * Safe where it happens: the edit modal has just closed, so the control is closed and focus is
 * returning to the field.
 */
const displayRevision = ref(0);

// reka's input re-reads its text only on a selection or a close, so a value cleared from outside
// (a type switch clearing a record key) would leave the old label showing over an empty field.
watch(
    () => (values.value.length === 0 ? null : values.value[0]),
    (next, previous) => {
        if (props.multiple || next !== null || previous === null || isOpen.value) {
            return;
        }

        // Written to the element rather than remounting the control, which would drop focus from
        // a select the reader is on while the answer lands.
        const element = inputRef.value?.$el as HTMLInputElement | undefined;

        if (element instanceof HTMLInputElement) {
            element.value = "";
        }
    },
);

/** The pair as it should now read, whichever list it came from. */
function withEditedLabel(option: SelectOption): SelectOption {
    const edited = editedLabels.value.get(option.value);

    return edited === undefined ? option : { ...option, label: edited };
}

// What both presentations list: the wire's options plus anything created here, each with any
// edited label.
const availableOptions = computed<SelectOption[]>(() => {
    const known = new Set((props.options ?? []).map((option) => option.value));

    return [
        ...(props.options ?? []),
        ...created.value.filter((option) => !known.has(option.value)),
    ].map(withEditedLabel);
});

// The open state is controlled so the list opens on focus and click for browse-all, as the tags
// field does with native listeners; reka's own open and close decisions are mirrored through
// @update:open.
const isOpen = ref(false);

// reka writes the selected label into the input at mount and after every pick or
// close, so only an open list's text is a search.
const searchTerm = computed(() => (isOpen.value ? query.value : ""));

const form = inject(orielFormKey, undefined);

/** The body of an item select's options request: its path in the form as it stands now. */
function postBody(): Record<string, unknown> | undefined {
    return props.optionsPost === true ? { path: props.name, ...form?.searchState?.() } : undefined;
}

/** The body of a posted picker's table request. */
function tableBody(): Record<string, unknown> {
    return { path: props.name, table: true, ...form?.searchState?.() };
}

const async = useAsyncOptions({
    post: postBody,
    url: () => props.optionsUrl,
    query: searchTerm,
    debounceMs: () => props.searchDebounce ?? 1000,
    lazy: () => props.lazyOptions ?? false,
});

const combo = useOptionsCombobox({
    options: () => (async.active.value ? async.results.value.map(withEditedLabel) : availableOptions.value),
    selectedValues: () => values.value,
    query,
    showWhenEmpty: () => true,
    contains,
    excludeSelected: () => props.multiple ?? false,
    asyncActive: () => async.active.value,
});

// Every pair ever seen (static options, selectedOptions, async results), so a chip or the single
// input can label any current value without a fetch. The raw value is the fallback.
const knownLabels = ref(new Map<string | number | bigint, string>());

function learn(options: readonly ComboOption[] | undefined): void {
    if (!options?.length) {
        return;
    }

    const merged = new Map(knownLabels.value);

    for (const option of options) {
        merged.set(option.value, option.label);
    }

    knownLabels.value = merged;
}

learn(props.options);
learn(props.selectedOptions);
watch(async.results, learn);
watch(() => props.options, learn);
watch(() => props.selectedOptions, learn);

// A value an item's select has no label for, a cloned row's or a reordered round trip's, is named
// by the server, which reads the row.
const askedLabels = new Set<string | number | bigint>();

function learnLabels(): void {
    const unknown = values.value.filter((value) => !knownLabels.value.has(value) && !askedLabels.has(value) && !availableOptions.value.some((option) => option.value === value));
    const body = unknown.length === 0 ? undefined : postBody();
    const url = props.optionsUrl;

    if (body === undefined || url === undefined) {
        return;
    }

    unknown.forEach((value) => askedLabels.add(value));

    void sendJson("post", url, { ...body, labels: true }).then((result) => {
        if (result.ok) {
            learn(tolerantPairs(result.data));

            // reka's input re-reads its text only on a selection or a close, so a closed one is
            // remounted to show the label.
            if (!isOpen.value) {
                displayRevision.value += 1;
            }
        }
    });
}

watch(() => values.value.join("\u0000"), learnLabels, { immediate: true });

function labelFor(value: string | number | bigint): string {
    return knownLabels.value.get(value) ?? String(value);
}

// A table pick carries each row's key as a string; a value keeps its original type when the same
// record is picked again.
function onTablePick(keys: string[], labels: Map<string, string>): void {
    learn(keys.filter((key) => labels.has(key)).map((key) => ({ value: key, label: labels.get(key) ?? key })));

    const typed = keys.map((key) => values.value.find((value) => String(value) === key) ?? key);

    commitModel(props.multiple ? typed : (typed[0] ?? ""));
}

function removeLabelFor(value: string | number | bigint): string {
    return (props.translations?.remove ?? "Remove :label").replaceAll(":label", labelFor(value));
}

// Create option. The modal is the shared modal stack, opened with an action-shaped node built from
// this field's children, and the form inside is the ordinary OrielForm, so a validation failure
// keeps the modal open and a success closes that one modal by id. This adapter adds a token, a
// button, and what to do when the pair comes back.

const modals = useOrielModals();

// The same object open() handed to the modal, kept so a second submit in one open gets a fresh
// token. A token is consumed on arrival (added to a module-level `seen` set and removed from the
// handler map), so a second create reusing it would be dropped with nothing logged. `bodyFrom()`
// reads `props.submitExtras` at submit time, so writing the new token into this object in place
// needs no new reactive plumbing.
let submitExtras: Record<string, string> | undefined;

function applyCreated(pair: CreatedOptionPair): void {
    // Re-arm for a create-another loop: the registry consumed the token that just arrived, so the
    // next create in the same open would otherwise be dropped silently.
    if (submitExtras !== undefined) {
        submitExtras[CREATED_OPTION_TOKEN_KEY] = arm();
    }

    // The pair is the display contract, so no fetch and no reload. It joins the option list as
    // well as the label map, because the plain listbox renders its selection from its items, not a
    // label lookup.
    learn([{ value: pair.value, label: pair.label }]);

    if (!created.value.some((option) => option.value === pair.value)) {
        created.value = [...created.value, { value: pair.value, label: pair.label }];
    }

    // Committing through the path every pick uses makes this a user-intent edit: the stale verdict
    // retires and a live() field re-checks, since the value it judged has changed.
    commitModel(props.multiple ? [...values.value, pair.value] : pair.value);
}

/**
 * An edited pair replaces the option it names rather than appending. The value says which option
 * was edited and does not change, v5's semantics: its edit action refreshes the label and never
 * touches the field's state.
 */
function applyUpdated(pair: CreatedOptionPair): void {
    // Both halves of the display path: the combobox labels from the map, the plain listbox renders
    // the item it was given.
    learn([{ value: pair.value, label: pair.label }]);
    editedLabels.value = new Map(editedLabels.value).set(pair.value, pair.label);
    displayRevision.value += 1;

    // Re-committing the value it holds is deliberate: the pair the reader sees has changed, so a
    // stale verdict retires and a live() field re-checks, as for a created option.
    commitModel(props.multiple ? [...values.value] : (model.value ?? ""));
}

/**
 * A modal node for one of the two option forms, action-shaped so OrielModal renders it as a
 * clicked action's modal: `action` is where it submits, `modal` its chrome, the children the form.
 */
function optionModalNode(
    chrome: OptionModalChrome,
    slot: string,
    prefill: boolean,
): OrielNode {
    return {
        type: "action",
        props: {
            label: chrome.label,
            action: chrome.url,
            method: "post",
            // The submit label and width are author-tunable through one Oriel-only pair serving
            // both modals (v5 reaches both only through an Action-mutating closure that does not
            // port). Absent from the create modal, the label falls back to its own; the edit modal
            // always serializes "Save". Width uses the same key and enum as an Action's
            // modalWidth(). Prefill `true` means GET this url when the modal opens and fill the
            // form from the JSON, so the edit modal comes up filled with values read fresh at open
            // time, as in v5.
            modal: {
                heading: chrome.heading,
                submitLabel: chrome.submitLabel ?? chrome.label,
                ...(chrome.width !== undefined ? { width: chrome.width } : {}),
                ...(chrome.createAnotherLabel !== undefined ? { createAnotherLabel: chrome.createAnotherLabel } : {}),
                ...(prefill ? { prefill: true } : {}),
            },
        },
        children: props.node?.slots?.[slot] ?? [],
    };
}

const createModalNode = computed<OrielNode>(() =>
    optionModalNode(props.createOption ?? { url: "", label: "", heading: "" }, "create-option", false),
);

/**
 * The edit modal's node, with the selected value substituted into the url's `{key}`, which means
 * what it means on a row action: the key of the record the url addresses. The value is encoded,
 * since it reaches a URL path.
 */
const editModalNode = computed<OrielNode>(() => {
    const chrome = props.editOption;
    const value = values.value[0];

    return optionModalNode(
        {
            ...(chrome ?? { url: "", label: "", heading: "", submitLabel: "" }),
            url: (chrome?.url ?? "").replaceAll("{key}", encodeURIComponent(String(value ?? ""))),
        },
        "edit-option",
        true,
    );
});

/** Whether an edit affordance can act, as in v5. */
const canEditOption = computed(() => props.editOption !== undefined && values.value.length === 1);

function openOptionModal(node: OrielNode): void {
    release();

    // Both handlers for one token. The key the pair arrives on decides which runs, not the modal
    // opened, so a route that creates where an edit was expected appends the record it created.
    const token = arm();

    // The prefill url is resolved from the node, not left to the marker: `modal.prefill` is what
    // the node declares, and the host fetches the url open() hands it. A fresh token per open
    // makes idempotence structural: the token is consumed on arrival, so a repeated flash of it
    // routes nowhere.
    submitExtras = { [CREATED_OPTION_TOKEN_KEY]: token };

    modals.open(node, resolvePrefillUrl(node), undefined, submitExtras);
}

function openCreateModal(): void {
    if (props.createOption === undefined || props.disabled) {
        return;
    }

    openOptionModal(createModalNode.value);
}

function openEditModal(): void {
    if (!canEditOption.value || props.disabled) {
        return;
    }

    openOptionModal(editModalNode.value);
}

const { arm, release } = useOrielCreatedOptionChannel({
    created: applyCreated,
    updated: applyUpdated,
    onRelease: () => {
        submitExtras = undefined;
    },
});

const canClear = computed(() => !props.multiple && props.selectablePlaceholder && !props.disabled && selectAction.value === undefined && selected.value !== undefined);

const comboModel = computed<unknown>({
    get: () => (props.multiple ? values.value : (selected.value ?? null)),
    set: (value) => {
        if (props.multiple) {
            commitModel(Array.isArray(value) ? value : []);

            return;
        }

        commitModel(value ?? "");
    },
});

function removeValue(value: string | number | bigint): void {
    commitModel(values.value.filter((candidate) => candidate !== value));
}

// Backspace on an empty query removes the last chip, the tags keyboard model.
function onKeydown(event: KeyboardEvent): void {
    if (props.multiple && event.key === "Backspace" && query.value === "" && values.value.length > 0) {
        const last = values.value[values.value.length - 1];

        if (last !== undefined) {
            removeValue(last);
        }
    }
}

// The input is held by a template ref rather than looked up in the document: `useId()` is unique
// per app instance, so two Oriel apps on one page mint the same id, and `getElementById()` would
// bind both mounts' listeners to whichever rendered first.
const inputRef = ref<ComponentPublicInstance | null>(null);

function openList(event: Event): void {
    if (props.disabled || isQuietFocus(event)) {
        return;
    }

    isOpen.value = true;

    // The lazy mode's one request, fired on open rather than mount, so a field never opened costs
    // nothing, and once rather than per open, where v5 re-requests the identical list on every
    // open.
    async.open();

    // A single select opens browsing all options: reka seeds the search term with the display
    // value, which would filter the list to the current selection. Clearing it restores
    // browse-all; closing without a pick restores the display value through reka's blur reset.
    if (!props.multiple && query.value !== "") {
        query.value = "";
    }
}

// What the open list shows: async results while a typed query is served, the client-filtered
// static options otherwise, and a localized state when there is nothing to list.
const displayOptions = computed<ComboOption[]>(() => combo.filteredOptions.value);

const listState = computed<"loading" | "throttled" | "no-results" | "search-prompt" | "no-options" | "options">(() => {
    if (async.active.value && async.loading.value) {
        return "loading";
    }

    if (displayOptions.value.length > 0) {
        return "options";
    }

    if (async.active.value && async.throttled.value) {
        return "throttled";
    }

    if (query.value.trim().length > 0) {
        return "no-results";
    }

    if ((props.options ?? []).length === 0) {
        return props.optionsUrl !== undefined ? "search-prompt" : "no-options";
    }

    // Every static option is already chosen (a fully selected multiple).
    return "no-results";
});

const searchPromptLabel = computed(() => props.translations?.search_prompt ?? "Start typing to search…");
const loadingLabel = computed(() => props.translations?.loading ?? "Loading…");
const noResultsLabel = computed(() => props.translations?.no_results ?? "No results found");
const noOptionsLabel = computed(() => props.translations?.no_options ?? "No options");
// Read only when drawn: the shared strings live on the page's oriel bag.
const throttledLabel = computed(() => orielErrorMessages().throttled);
</script>

<template>
    <OrielFieldFrame
        v-bind="frameProps(props)"
        :error="hasError ? (error ?? 'true') : undefined"
        :errors="errors"
        :control-id="id"
        :autofocus="autofocus"
        :label-for="selectAction === undefined"
    >
        <template #control="{ describedBy, labelledBy }">
        <!--
          One flex row holds the control and, when the field declares a create form, the
          affordance beside it. The row is always present, so without a create button the control
          is the only flex child and its geometry is unchanged.
        -->
        <OrielAffixes
            :extra-attributes="extraAttributes"
            :slots="node?.slots"
            :prefix="prefix"
            :suffix="suffix"
            :prefix-icon="prefixIcon"
            :suffix-icon="suffixIcon"
            :prefix-icon-color="prefixIconColor"
            :suffix-icon-color="suffixIconColor"
        >
        <OrielTableSelect
            v-if="selectAction"
            :action="selectAction"
            :values="values"
            :label-for="labelFor"
            :multiple="multiple"
            :placeholder="shownPlaceholder"
            :badge="badge"
            :badge-color="badgeColor"
            :disabled="disabled"
            :labelled-by="labelledBy"
            :described-by="describedBy"
            :name="name"
            :table-post="tablePost"
            :table-body="tableBody"
            @pick="onTablePick"
        />
        <div v-else class="flex items-start gap-2">
        <!--
          The combobox modes (searchable single, chips multiple, async) share one reka
          composition.
        -->
        <ComboboxRoot
            v-if="combobox"
            :key="`display-${displayRevision}`"
            :model-value="comboModel as never"
            :open="isOpen"
            :multiple="multiple ?? false"
            :ignore-filter="true"
            :disabled="disabled"
            class="relative min-w-0 flex-1"
            data-oriel-select-combobox
            :data-oriel-select="name"
            @update:model-value="(value: unknown) => (comboModel = value)"
            @update:open="(value: boolean) => (isOpen = value)"
        >
            <ComboboxAnchor
                data-affix-control="grow"
                :class="
                    cn(
                        'flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs transition-[color,box-shadow] outline-none',
                        'focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
                        hasError && 'border-destructive focus-within:ring-destructive/20 dark:focus-within:ring-destructive/40',
                        disabled && 'cursor-not-allowed opacity-50',
                    )
                "
                @keydown="onKeydown"
            >
                <template v-if="multiple">
                    <span
                        v-for="value in values"
                        :key="String(value)"
                        :data-oriel-select-chip="String(value)"
                        class="flex items-center rounded bg-secondary text-secondary-foreground"
                    >
                        <span class="px-2 py-0.5 text-sm">{{ labelFor(value) }}</span>
                        <button
                            type="button"
                            :aria-label="removeLabelFor(value)"
                            :disabled="disabled"
                            class="me-1 flex rounded p-0.5 hover:bg-secondary-foreground/10"
                            @click="removeValue(value)"
                        >
                            <X class="size-3.5" aria-hidden="true" />
                        </button>
                    </span>
                </template>

                <ComboboxInput
                    :id="id"
                    ref="inputRef"
                    v-model="query"
                    :display-value="multiple ? () => '' : (value: unknown) => (value === null || value === undefined || value === '' ? '' : labelFor(value as string | number | bigint))"
                    :placeholder="values.length === 0 ? shownPlaceholder : undefined"
                    :disabled="disabled"
                    :aria-required="required || undefined"
                    :aria-invalid="hasError ? true : undefined"
                    :aria-describedby="describedBy"
                    v-bind="extraInputAttributes"
                    :class="cn('min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed', canClear && 'me-6')"
                    @focus="openList"
                    @click="openList"
                />

                <!-- Decorative: the accessible name and state live on the combobox input. -->
                <ChevronDown class="size-4 shrink-0 text-foreground/60" aria-hidden="true" />
            </ComboboxAnchor>

            <!--
              Mounted unconditionally: reka assigns contentId at ComboboxContent setup and the
              input's aria-controls reads it non-reactively, so v-if-gated content would leave
              that attribute empty (an axe critical). reka's Presence keeps it closed.
            -->
            <ComboboxContent
                position="popper"
                :side-offset="4"
                :aria-label="label"
                tabindex="0"
                data-oriel-select-listbox
                :class="
                    cn(
                        'z-50 mt-1 max-h-64 w-(--reka-combobox-trigger-width) max-w-(--reka-combobox-content-available-width) overflow-y-auto p-1',
                        'rounded-md border bg-popover text-popover-foreground shadow-md',
                    )
                "
            >
                <!--
                  The status line is the listbox's only child whenever the list is empty, and
                  reka's content carries role="listbox", which may own only options and groups; a
                  plain div is an aria-required-children critical. So it takes role="option" with
                  aria-disabled, the standard empty-state item.
                -->
                <div
                    v-if="listState === 'loading'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-oriel-select-loading
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ loadingLabel }}
                </div>
                <div
                    v-else-if="listState === 'throttled'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-oriel-select-throttled
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ throttledLabel }}
                </div>
                <div
                    v-else-if="listState === 'search-prompt'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-oriel-select-search-prompt
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ searchPromptLabel }}
                </div>
                <div
                    v-else-if="listState === 'no-options'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-oriel-select-no-options
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ noOptionsLabel }}
                </div>
                <div
                    v-else-if="listState === 'no-results'"
                    role="option"
                    aria-disabled="true"
                    aria-selected="false"
                    data-oriel-select-no-results
                    class="px-2 py-1.5 text-sm text-foreground/75"
                >
                    {{ noResultsLabel }}
                </div>

                <ComboboxItem
                    v-for="option in displayOptions"
                    :key="String(option.value)"
                    :value="option.value"
                    :disabled="option.disabled === true"
                    :data-oriel-select-option="String(option.value)"
                    class="relative flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:font-medium data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                >
                    {{ option.label }}
                </ComboboxItem>
            </ComboboxContent>
            <!-- v5's clear button, drawn inside the control before the chevron as v5's is, so the row keeps its width. -->
            <button
                v-if="canClear"
                type="button"
                :aria-label="clearLabel"
                data-oriel-select-clear
                class="absolute end-7 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                @click="commitModel('')"
            >
                <X class="size-4" aria-hidden="true" />
            </button>
        </ComboboxRoot>

        <div v-else class="relative min-w-0 flex-1">
        <Select :key="`display-${displayRevision}`" v-model="selected" :disabled="disabled" :required="required" @update:model-value="live && validate()">
            <SelectTrigger
                :id="id"
                data-affix-control="fixed"
                :data-oriel-select="name"
                :class="cn('w-full min-w-0', canClear && '*:data-[slot=select-value]:me-6')"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                v-bind="extraInputAttributes"
            >
                <SelectValue :placeholder="shownPlaceholder" />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="option in availableOptions"
                    :key="String(option.value)"
                    :value="option.value"
                    :disabled="option.disabled === true"
                >
                    {{ option.label }}
                </SelectItem>
            </SelectContent>
        </Select>
            <!-- v5's clear button, drawn inside the control before the chevron as v5's is, so the row keeps its width. -->
            <button
                v-if="canClear"
                type="button"
                :aria-label="clearLabel"
                data-oriel-select-clear
                class="absolute end-7 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                @click="commitModel('')"
            >
                <X class="size-4" aria-hidden="true" />
            </button>
        </div>

            <!--
              The affordance's size follows the control it serves: the plain listbox trigger is
              h-8 and the combobox anchor min-h-9, so one fixed size would overhang one of them.

              The create affordance sits outside the combobox anchor: the anchor's open-on-focus
              contract is driven by native listeners on the input, so a focusable sibling inside
              it would need that contract re-derived. It carries a real accessible name rather
              than relying on the icon, as the DatePicker trigger does.
            -->
            <Button
                v-if="createOption"
                type="button"
                variant="outline"
                :size="combobox ? 'icon-lg' : 'icon'"
                :disabled="disabled"
                :aria-label="createOption.label"
                data-oriel-select-create
                :data-oriel-select-create-for="name"
                @click="openCreateModal()"
            >
                <Plus class="size-4" aria-hidden="true" />
            </Button>

            <!--
              The edit affordance, outside the anchor for the same reason. It renders only while a
              single option is selected, as in v5: an edit modal with nothing to edit has no url.
            -->
            <Button
                v-if="editOption && canEditOption"
                type="button"
                variant="outline"
                :size="combobox ? 'icon-lg' : 'icon'"
                :disabled="disabled"
                :aria-label="editOption.label"
                data-oriel-select-edit
                :data-oriel-select-edit-for="name"
                @click="openEditModal()"
            >
                <Pencil class="size-4" aria-hidden="true" />
            </Button>
        </div>
        </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
