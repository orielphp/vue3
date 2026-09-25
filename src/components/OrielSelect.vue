<script lang="ts">
// ADR-0046: the create-option form is authored as this node's own children (the
// ADR-0018 D2 shape), so the adapter needs the raw node to hand that subtree to
// the modal it opens. The marker opts it into receiving the node.
export default {
    orielReceivesNode: true,
};

/**
 * A wire option pair. Exported because the emitted declaration for this
 * component references it: a local interface here makes `vite build`'s dts pass
 * report TS4025 while still exiting zero, which is the shape of coverage hole
 * the doctrine names (a tool that cannot emit for a file is not checking it).
 */
export interface SelectOption {
    value: string | number;
    label: string;
}

/**
 * One option modal's chrome. `submitLabel` and `width` are both optional because
 * both are Oriel-only setters (ADR-0061 V3) and the create modal serializes
 * neither by default: its submit label falls back to its own label, and an
 * undeclared width takes OrielModal's default exactly as an Action's does.
 *
 * Exported for the same reason SelectOption is: the emitted declaration
 * references it through the props type, and a local interface makes the dts
 * pass report TS4025 while still exiting zero.
 */
export interface OptionModalChrome {
    url: string;
    label: string;
    heading: string;
    submitLabel?: string;
    width?: string;
    // ADR-0093. Present only on a multiple() select's CREATE modal, which is
    // v5's own gate: a single select replaces rather than appends, so a second
    // create there would silently discard the first.
    createAnotherLabel?: string;
}
</script>

<script setup lang="ts">
import {
    ComboboxAnchor,
    ComboboxContent,
    ComboboxInput,
    ComboboxItem,
    ComboboxRoot,
    useFilter,
} from "reka-ui";
import { ChevronDown, Pencil, Plus, X } from "@lucide/vue";
import { usePage } from "@inertiajs/vue3";
import type { ComponentPublicInstance } from "vue";
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAsyncOptions } from "@/composables/orielAsyncOptions";
import { useOptionsCombobox, type ComboOption } from "@/composables/orielOptionsCombobox";
import { useOrielField } from "@/composables/orielForm";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import type { CreatedOptionPair } from "@/lib/optionResults";
import {
    CREATED_OPTION_TOKEN_KEY,
    consumeOptionResults,
    mintCreatedOptionToken,
    registerOptionResult,
    unregisterOptionResult,
} from "@/lib/optionResults";
import { cn } from "@/lib/utils";
import type { OrielNode } from "@/protocol";

// The select adapter (ADR-0006, broadened by ADR-0031). Three presentations
// share one wire node: the plain listbox (the ADR-0006 original), a combobox
// with a filter input under searchable() or optionsUrl, and a chips combobox
// under multiple() (array state per ADR-0027, suggestion-only: Enter commits
// only reka's highlighted option, Backspace on an empty query removes the
// last chip). Static options filter client-side; an optionsUrl serves typed
// queries through useAsyncOptions (debounced, min-chars 1, ADR-0018 D3
// read-only containment). selectedOptions carries the current value's pair
// when the options miss it, so a prefilled form renders its label with zero
// fetches (the ADR-0031 D5 edit-value guarantee); an unresolvable value
// falls back to its raw string form.
const props = defineProps<OrielFieldProps & OrielAffixProps & {
    placeholder?: string;
    options?: SelectOption[];
    selectedOptions?: SelectOption[];
    default?: string | number | Array<string | number>;
    multiple?: boolean;
    searchable?: boolean;
    optionsUrl?: string;
    lazyOptions?: boolean;
    searchDebounce?: number;
    translations?: { search_prompt?: string; loading?: string; no_results?: string; no_options?: string; remove?: string };
    // ADR-0046 and ADR-0053: the two option-form chrome objects. The forms
    // themselves ride the node's `create-option` and `edit-option` slots, which is
    // why this adapter takes the raw node.
    createOption?: OptionModalChrome;
    editOption?: OptionModalChrome;
    node?: OrielNode;}>();

const id = useId();
const combobox = computed(() => (props.multiple ?? false) || (props.searchable ?? false) || props.optionsUrl !== undefined);

const fallback = props.multiple ? (Array.isArray(props.default) ? props.default : []) : (props.default ?? "");
const { model, error, errors, validate } = useOrielField<unknown>(() => props.name, fallback);
const hasError = computed(() => errors.value.length > 0);

// The selected values, mode-normalized: a multiple select holds a list, a
// single select holds one scalar mapped to a zero-or-one list.
const values = computed<Array<string | number>>(() => {
    if (props.multiple) {
        return Array.isArray(model.value) ? (model.value as Array<string | number>) : [];
    }

    return model.value === "" || model.value === undefined || model.value === null ? [] : [model.value as string | number];
});

function commitModel(value: unknown): void {
    model.value = value;

    if (props.live) {
        validate();
    }
}

// ---- The plain listbox (the ADR-0006 original, untouched semantics) ----

// Reka's SelectRoot shows the placeholder only when it has no value, but the
// form state uses "" for "no selection". Map "" to undefined for the control
// and back to "" for the form so a required, unselected field stays empty.
const selected = computed<string | number | undefined>({
    get: () => (model.value === "" || model.value === undefined || model.value === null ? undefined : (model.value as string | number)),
    set: (value) => {
        model.value = value ?? "";
    },
});

// ---- The combobox modes (ADR-0031 D4/D5) ----

const query = ref("");
const { contains } = useFilter({ sensitivity: "base" });

// Options created through this field during this visit (ADR-0046). They sit
// beside the wire's own options rather than in them, so a re-render that brings
// fresh options cannot silently drop a pair the reader just made, and a
// redirect that DOES bring it back is deduplicated by value below.
const created = ref<SelectOption[]>([]);

// Labels edited through this field during this visit (ADR-0053 D2). They cannot be
// written into `created`, because the option that was edited is usually the WIRE's
// own, and this component does not get to mutate its props. So the new label rides
// an overrides map that is applied where the lists are composed, which covers a
// wire option, a created one, and an async result alike.
const editedLabels = ref(new Map<string | number, string>());

/**
 * Bumped whenever an edit changes a label, and used to KEY the control so it
 * remounts (ADR-0053 D2).
 *
 * This is not blunt for want of a narrower fix; it is the narrowest fix there is,
 * because both presentations cache the rendered label and neither re-derives it
 * from a label change. reka's `SelectItem` captures its `textValue` once at mount
 * (`textValue.value = ((textValue.value || node?.textContent) ?? "").trim()`), and
 * its `ComboboxInput` re-runs `displayValue` only from `resetSearchTerm`, which
 * fires on a selection or a close. The value is deliberately unchanged by an edit,
 * so nothing either of them listens to has moved.
 *
 * Filament has the same problem and solves it the same way one layer over: its edit
 * action deletes the cached label and re-reads it. The difference is that its
 * re-read is a second RPC and this is a remount of one control, with the label
 * already in hand.
 *
 * It is safe where it happens: the edit modal has just closed, so the control is
 * closed and focus is returning to the field rather than sitting inside it.
 */
const displayRevision = ref(0);

/** The pair as it should now READ, whichever list it came from. */
function withEditedLabel(option: SelectOption): SelectOption {
    const edited = editedLabels.value.get(option.value);

    return edited === undefined ? option : { ...option, label: edited };
}

// What both presentations list: the wire's options plus anything created here, each
// carrying whatever label an edit has since given it.
const availableOptions = computed<SelectOption[]>(() => {
    const known = new Set((props.options ?? []).map((option) => option.value));

    return [
        ...(props.options ?? []),
        ...created.value.filter((option) => !known.has(option.value)),
    ].map(withEditedLabel);
});

// The listbox open state is controlled so it opens on focus and click for the
// browse-all case, mirroring the tags composition's proven native-listener
// pattern; reka's own open/close decisions are mirrored through @update:open.
const isOpen = ref(false);

// reka writes the selected label into the input at mount and after every pick or
// close, so only an open list's text is a search.
const searchTerm = computed(() => (isOpen.value ? query.value : ""));

const async = useAsyncOptions({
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
    // A multi-select hides chosen options; a single select keeps them listed.
    excludeSelected: () => props.multiple ?? false,
    asyncActive: () => async.active.value,
});

// Every pair ever seen (static options, the selectedOptions guarantee, async
// results) so a chip or the single input can label any current value without
// a fetch. The raw value is the honest fallback (ADR-0031 D5).
const knownLabels = ref(new Map<string | number, string>());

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

function labelFor(value: string | number): string {
    return knownLabels.value.get(value) ?? String(value);
}

function removeLabelFor(value: string | number): string {
    return (props.translations?.remove ?? "Remove :label").replaceAll(":label", labelFor(value));
}

// ---- Create option (ADR-0046) ----
//
// Nothing here is new machinery. The modal is the ADR-0018 stack, opened with
// an action-shaped node built from this field's own children; the form inside it
// is the ordinary OrielForm with its shipped submit lifecycle, so a validation
// failure keeps the create modal open and a success closes exactly that one
// modal by its id. All this adapter adds is a token, a button, and what to do
// when the pair comes back.

const modals = useOrielModals();

// Read defensively, the orielErrorMessages() pattern: a select mounted outside
// an Inertia page (which is how every unit test mounts one) has no page object.
const page = usePage() as { props?: { oriel?: { createdOptions?: unknown; updatedOptions?: unknown } } } | undefined;

// The token this select is waiting on. Held here rather than in the registry's
// key space so a second open replaces the first, and released on unmount so a
// pair can never be written into a field that has gone.
let pendingToken: string | undefined;

// The SAME OBJECT the open() call handed to the modal, kept so a second submit
// inside one open can be given a fresh token (ADR-0093).
//
// ONE TOKEN PER OPEN WAS A DEFECT THE MOMENT A MODAL COULD SUBMIT TWICE, and it
// failed silently. A token is consumed on arrival — added to a module-level
// `seen` set and deleted from the handler map — so a second create re-sending
// the first one short-circuits BEFORE the dev warning about an unclaimed token
// and is dropped with nothing logged. `bodyFrom()` reads `props.submitExtras`
// at submit time, so writing the new token into this object in place is
// observed with no new reactive plumbing.
let submitExtras: Record<string, string> | undefined;

function mintToken(): string {
    const token = mintCreatedOptionToken();

    pendingToken = token;
    registerOptionResult(token, { created: applyCreated, updated: applyUpdated });

    return token;
}

function releaseToken(): void {
    if (pendingToken !== undefined) {
        unregisterOptionResult(pendingToken);
        pendingToken = undefined;
    }

    submitExtras = undefined;
}

function applyCreated(pair: CreatedOptionPair): void {
    pendingToken = undefined;

    // Re-arm for a "create & create another" loop. The registry consumed the
    // token that just arrived, so without this the NEXT create inside the same
    // open would be dropped in silence.
    if (submitExtras !== undefined) {
        submitExtras[CREATED_OPTION_TOKEN_KEY] = mintToken();
    }

    // The pair IS the display contract (ADR-0031 D5), so no fetch and no
    // options reload. It joins the OPTION LIST as well as the label map,
    // because the plain listbox renders its selection from the items it was
    // given rather than from a label lookup: learning the label alone left the
    // trigger blank on a value reka had no item for.
    learn([{ value: pair.value, label: pair.label }]);

    if (!created.value.some((option) => option.value === pair.value)) {
        created.value = [...created.value, { value: pair.value, label: pair.label }];
    }

    // Committing through the same path every pick uses is what makes this a
    // user-intent edit rather than a programmatic set: the stale verdict retires
    // (ADR-0043) and a live() field re-checks, which is correct, because the
    // value it judged has changed.
    commitModel(props.multiple ? [...values.value, pair.value] : pair.value);
}

/**
 * An edited pair REPLACES the option it names rather than appending beside it
 * (ADR-0053 D2). The value identifies which option was edited and does not change,
 * which is v5's semantics: its edit action refreshes the label and never touches
 * the field's state.
 */
function applyUpdated(pair: CreatedOptionPair): void {
    pendingToken = undefined;

    // Both halves of the display path, because they answer different presentations:
    // the combobox labels from the map, the plain listbox renders the item it was
    // given. Replacing in one and not the other is exactly the defect ADR-0046's
    // browser layer caught on the create side, one message type earlier.
    learn([{ value: pair.value, label: pair.label }]);
    editedLabels.value = new Map(editedLabels.value).set(pair.value, pair.label);
    displayRevision.value += 1;

    // Re-committing the value it already holds is deliberate, not a no-op: the pair
    // the reader is looking at has changed, so a stale verdict retires (ADR-0043)
    // and a live() field re-checks, exactly as an arriving created option does.
    commitModel(props.multiple ? [...values.value] : (model.value ?? ""));
}

/**
 * A modal node for one of the two option forms, action-shaped so OrielModal renders
 * it exactly as it renders a clicked action's modal: `action` is where it submits,
 * the `modal` object is its chrome, and the children are the form.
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
            // The submit label and the width are AUTHOR-TUNABLE since ADR-0061 V3,
            // through one Oriel-only pair that serves both modals (v5 has neither
            // name, reaching both only through the Action-mutating closure that does
            // not port). Absent from the create modal's chrome means "unset", so it
            // still falls back to its own label — its three words are all "Create" —
            // while the edit modal always serializes a default of "Save".
            // Width rides the same key and the same enum an Action's modalWidth()
            // uses, so OrielModal maps it with no change at all.
            // Prefill is the ADR-0018 A2 seam: `true` means GET this same url when
            // the modal opens and fill the form from the JSON it answers with. That
            // is how the edit modal comes up filled, and it keeps v5's actual
            // property, which is that the values are read fresh at open time.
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
 * The edit modal's node, with the selected value substituted into the url.
 *
 * `{key}` is the same placeholder a row action's url carries and means the same
 * thing, so the substitution reads the same way here: the key of the one record the
 * url addresses. The value is encoded, because it reaches a URL path.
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

/** Whether an edit affordance can act, which is v5's `visible(fn () => filled($state))`. */
const canEditOption = computed(() => props.editOption !== undefined && values.value.length === 1);

function openOptionModal(node: OrielNode): void {
    releaseToken();

    // BOTH handlers, for one token. Which one runs is decided by the key the pair
    // arrives on rather than by the modal that was opened, so a route that creates
    // where an edit was expected appends the record it really created.
    const token = mintToken();

    // The prefill url is RESOLVED from the node rather than left to the marker
    // alone: `modal.prefill` is what the node declares, and the host fetches the
    // url the open() call hands it. Declaring the marker without resolving it is
    // exactly how the edit modal first shipped opening empty, with a unit test
    // green on the marker and the browser layer catching the effect.
    //
    // A fresh token per open is what makes idempotence structural: the token is
    // consumed on arrival, so a repeated flash of the same one routes nowhere.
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

watch(
    () => page?.props?.oriel?.createdOptions,
    (arrivals) => consumeOptionResults(arrivals, "created"),
    { immediate: true },
);

// The edited half rides its own key beside the created one (ADR-0053 D2) and routes
// through the SAME token registry. The key is the instruction: this watcher asks for
// the replace handler, the one above for the append handler.
watch(
    () => page?.props?.oriel?.updatedOptions,
    (arrivals) => consumeOptionResults(arrivals, "updated"),
    { immediate: true },
);

onBeforeUnmount(releaseToken);

// The combobox model reka binds: an array under multiple, a scalar otherwise.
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

function removeValue(value: string | number): void {
    commitModel(values.value.filter((candidate) => candidate !== value));
}

// Backspace on an empty query removes the last chip, the tags keyboard model
// carried over to the multiple select.
function onKeydown(event: KeyboardEvent): void {
    if (props.multiple && event.key === "Backspace" && query.value === "" && values.value.length > 0) {
        const last = values.value[values.value.length - 1];

        if (last !== undefined) {
            removeValue(last);
        }
    }
}

// The input is held by a template REF rather than looked up in the document.
// `useId()` is unique per APP INSTANCE, so two Oriel apps on one page mint the
// same id and a `getElementById()` lookup binds both mounts' listeners to
// whichever rendered first, leaving the second control inert.
const inputRef = ref<ComponentPublicInstance | null>(null);
let inputEl: HTMLElement | null = null;

function openList(): void {
    if (props.disabled) {
        return;
    }

    isOpen.value = true;

    // The lazy mode's one request (ADR-0061 D1). It fires here rather than on
    // mount, because a field the user never opens should cost nothing, and it
    // fires once rather than per open, which is where this exceeds v5: v5's
    // dynamic-options select re-requests the identical list on every open with
    // no cache of any kind (`select.js:1443-1494` at v5.7.6).
    async.open();

    // A single select opens browsing all options: reka seeds the search term
    // with the display value, which would filter the list down to the current
    // selection. Clearing it restores browse-all; closing without a pick
    // restores the display value through reka's own blur reset.
    if (!props.multiple && query.value !== "") {
        query.value = "";
    }
}

onMounted(() => {
    if (!combobox.value) {
        return;
    }

    inputEl = (inputRef.value?.$el as HTMLElement | undefined) ?? null;
    inputEl?.addEventListener("focus", openList);
    inputEl?.addEventListener("click", openList);
});

onBeforeUnmount(() => {
    inputEl?.removeEventListener("focus", openList);
    inputEl?.removeEventListener("click", openList);
});

// What the open list shows (ADR-0031 D3): the async results while a typed
// query is being served, the client-filtered static options otherwise, and
// one of the localized states when there is nothing to list.
const displayOptions = computed<ComboOption[]>(() => combo.filteredOptions.value);

const listState = computed<"loading" | "no-results" | "search-prompt" | "no-options" | "options">(() => {
    if (async.active.value && async.loading.value) {
        return "loading";
    }

    if (displayOptions.value.length > 0) {
        return "options";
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
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="hasError ? (error ?? 'true') : undefined"
        :errors="errors"
        :control-id="id"
        :slots="node?.slots"
    >
        <template #control="{ describedBy }">
        <!-- One flex row holds the control and, when the field declares a
        create form, the affordance beside it (ADR-0046). The row is always
        present so the two cases share one structure; the control is the only
        flex child without a create button, which is why its geometry is
        unchanged (asserted, per rule 3(c), rather than assumed). -->
        <OrielAffixes
            :prefix="prefix"
            :suffix="suffix"
            :prefix-icon="prefixIcon"
            :suffix-icon="suffixIcon"
            :prefix-icon-color="prefixIconColor"
            :suffix-icon-color="suffixIconColor"
        >
        <div class="flex items-start gap-2">
        <!-- The combobox modes (ADR-0031): searchable single, chips multiple,
        and the async path, sharing one reka composition. -->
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
                            class="mr-1 flex rounded p-0.5 hover:bg-secondary-foreground/10"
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
                    :display-value="multiple ? () => '' : (value: unknown) => (value === null || value === undefined || value === '' ? '' : labelFor(value as string | number))"
                    :placeholder="values.length === 0 ? placeholder : undefined"
                    :disabled="disabled"
                    :aria-required="required || undefined"
                    :aria-invalid="hasError ? true : undefined"
                    :aria-describedby="describedBy"
                    class="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                />

                <!-- The dropdown affordance: decorative, the accessible name
                and state live on the combobox input. -->
                <ChevronDown class="size-4 shrink-0 text-foreground/60" aria-hidden="true" />
            </ComboboxAnchor>

            <!-- Mounted unconditionally: reka's contentId is assigned at
            ComboboxContent setup and read non-reactively by the input's
            aria-controls, so a v-if-gated content would leave that attribute
            empty (an axe critical). reka's own Presence keeps it closed. -->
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
                <!-- The status line is the listbox's ONLY child whenever the list
                is empty, and reka's content element carries role="listbox", which
                may only own options and groups. A plain div here is an
                aria-required-children violation at CRITICAL, so the status line
                takes role="option" with aria-disabled, the standard empty-state
                item pattern. It was unreachable until ADR-0047's picker, which is
                the first select with NO options until something is typed: every
                earlier async select preloaded or carried static options, so the
                list was never both open and optionless. -->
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
                    :data-oriel-select-option="String(option.value)"
                    class="relative flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:font-medium"
                >
                    {{ option.label }}
                </ComboboxItem>
            </ComboboxContent>
        </ComboboxRoot>

        <!-- The plain listbox, the ADR-0006 original. -->
        <Select v-else :key="`display-${displayRevision}`" v-model="selected" :disabled="disabled" :required="required" @update:model-value="live && validate()">
            <SelectTrigger
                :id="id"
                :data-oriel-select="name"
                class="w-full min-w-0 flex-1"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
            >
                <SelectValue :placeholder="placeholder" />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="option in availableOptions"
                    :key="String(option.value)"
                    :value="option.value"
                >
                    {{ option.label }}
                </SelectItem>
            </SelectContent>
        </Select>

            <!-- The affordance size follows the CONTROL it serves rather than being
            fixed: the plain listbox trigger is h-8 and the combobox anchor is
            min-h-9, so one size left a 4px overhang on every plain select. That was
            already true of the create button alone (ADR-0046) and the visual review
            of the second one is what caught it.

            The create affordance sits OUTSIDE the combobox anchor on
            purpose. The anchor's open-on-focus contract is driven by native
            listeners bound to the input itself, so a focusable sibling inside it
            would have to re-derive that contract for every select, not just the
            ones that can create. It carries a real accessible name rather than
            relying on the icon, which is the parity-is-the-floor line the
            DatePicker trigger already walks. -->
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

            <!-- The edit affordance (ADR-0053 D2), beside the create one and for
            the same reason it sits outside the anchor. It renders only while a
            single option is selected, which is v5's own
            `visible(fn () => filled($this->getState()))`: an edit modal with
            nothing to edit has no url to build. -->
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
