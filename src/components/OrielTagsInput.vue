<script setup lang="ts">
import {
    ComboboxAnchor,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxRoot,
    TagsInputInput,
    TagsInputRoot,
    useFilter,
} from "reka-ui";
import type { ComponentPublicInstance } from "vue";
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { TagsInputItem, TagsInputItemDelete, TagsInputItemText } from "@/components/ui/tags-input";
import { useTagsCombobox } from "@/composables/orielTagsCombobox";
import { useOrielField } from "@/composables/orielForm";
import { cn } from "@/lib/utils";
import { tagSurfaceClass } from "@/lib/colorVariant";
import { tagSplitDelimiter } from "@/lib/tagSplit";
import { useSortable } from "@vueuse/integrations/useSortable";

// Free-text tags with autocomplete (ADR-0027 D7, listbox amendment 2026-07-19).
// The value is always an array of strings. suggestions() are surfaced as a
// filtered listbox anchored to the input (the reka Combobox + TagsInput
// composition, hand-assembled here rather than through a shadcn wrapper whose
// InputGroup shape does not fit tags). Enter/comma commit the typed free text;
// Enter after roving into the list with the arrow keys commits the highlighted
// suggestion; a pointer click commits one too. Child-key errors (tags.1)
// aggregate under the field via the shared errors list.
// showSuggestionsWhenEmpty defaults to true: the wire omits it at that default
// and only emits false on opt-out. Vue coerces an absent boolean prop to false,
// so withDefaults restores the browse-all default when the flag is absent (the
// same pattern the DatePicker uses for native).
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & {
        placeholder?: string;
        suggestions?: string[];
        default?: string[];
        translations?: { remove?: string; suggestions?: string; no_suggestions?: string };
        showSuggestionsWhenEmpty?: boolean;
        // ADR-0089. splitKeys are KEY NAMES as event.key reports them, which
        // is v5's vocabulary; the paste split derives its pattern from the
        // same list, exactly as v5 does.
        splitKeys?: string[];
        tagPrefix?: string;
        tagSuffix?: string;
        color?: string;
        reorderable?: boolean;
        node?: OrielNode;
    }>(),
    { showSuggestionsWhenEmpty: true },
);

const inputId = useId();
const { model, errors, validate } = useOrielField<string[]>(() => props.name, props.default ?? []);
const hasError = computed(() => errors.value.length > 0);

// The one shared value model: both ComboboxRoot and TagsInputRoot bind it, so a
// suggestion select and a free-text add both land in the same array. Writing
// through it re-validates a live field.
const tags = computed<string[]>({
    get: () => (Array.isArray(model.value) ? model.value : []),
    set: (value) => {
        model.value = value;
        if (props.live) {
            validate();
        }
    },
});

// The combobox query, shared with reka's ComboboxInput (its filterSearch).
const query = ref("");
const { contains } = useFilter({ sensitivity: "base" });

// The listbox open state is controlled so it opens on focus for the browse-all
// case (reka's own openOnFocus does not reach the input through the as-child
// TagsInput composition). We still mirror reka's own open/close decisions through
// @update:open, so its blur-race carve-out (a pointer-down on a non-focusable
// option does not close the list) and its close-on-select/escape are preserved.
const isOpen = ref(false);

function openWhenBrowseAll(): void {
    if (combo.hasSuggestions.value && props.showSuggestionsWhenEmpty) {
        isOpen.value = true;
    }
}

// A native focus/click listener on the actual input, because reka's own
// openOnFocus handler and a forwarded @focusin both fail to reach the input
// through the as-child chain; this is the one reliable open-on-focus signal. The
// input is held by a template REF on the INNER element of that chain rather than
// looked up in the document: `useId()` is unique per APP INSTANCE, so two Oriel
// apps on one page mint the same id and a `getElementById()` lookup binds both
// mounts' listeners to whichever rendered first.
const inputRef = ref<ComponentPublicInstance | null>(null);
let inputEl: HTMLElement | null = null;

onMounted(() => {
    inputEl = (inputRef.value?.$el as HTMLElement | undefined) ?? null;
    inputEl?.addEventListener("focus", openWhenBrowseAll);
    inputEl?.addEventListener("click", openWhenBrowseAll);
});

onBeforeUnmount(() => {
    inputEl?.removeEventListener("focus", openWhenBrowseAll);
    inputEl?.removeEventListener("click", openWhenBrowseAll);
});

const combo = useTagsCombobox({
    suggestions: () => props.suggestions ?? [],
    tags,
    query,
    showWhenEmpty: () => props.showSuggestionsWhenEmpty,
    contains,
});

// Typing resets roving so a later plain Enter commits free text again; any commit
// clears the query (reka clears on select, commitFreeText clears on free text).
watch(query, () => combo.resetRove());

const suggestionsLabel = computed(() => props.translations?.suggestions ?? "Suggestions");
const noSuggestionsLabel = computed(() => props.translations?.no_suggestions ?? "No matching suggestions");

function removeLabel(tag: string): string {
    return (props.translations?.remove ?? "Remove :label").replaceAll(":label", tag);
}

// The conditional-Enter glue. Attached in the capture phase on the anchor (an
// ancestor of the input) so it runs before reka's own keydown handlers on the
// input: a plain Enter is intercepted and commits free text, stopping reka from
// taking the auto-highlighted suggestion; a roved Enter is left to propagate so
// reka commits the highlighted suggestion. Arrow keys only mark roving, then
// propagate so reka moves the highlight.
const chipClass = computed(() => tagSurfaceClass(props.color));

/*
 * v5 uses ONE list for two jobs (tags-input.js:76,91-99): the keys that commit
 * on keydown, and — escaped and joined into one alternation — the pattern that
 * splits pasted text. reka's TagsInputRoot takes a single `delimiter`, string
 * or RegExp, so the list becomes a RegExp for the paste half while the keydown
 * half stays in this component's own capture handler beside Enter.
 *
 * Absent, the delimiter stays the comma the field has always had, so a field
 * that never calls splitKeys() behaves exactly as before.
 */
const splitPattern = computed(() => tagSplitDelimiter(props.splitKeys));

const tagList = ref<HTMLElement | null>(null);

/*
 * The stored array IS the order, so a drag writes the field's own value and
 * nothing is arbitrated server-side.
 *
 * Bound exactly the way the Repeater binds its own (ADR-0043): a GETTER that
 * returns null when reordering is off, plus watchElement, because useSortable
 * otherwise only calls tryOnMounted(start) — bound once at mount or never,
 * which is the lifecycle that shipped broken there. Sortable then moves the
 * DOM node itself, so the node is put back before the order is applied through
 * state, leaving Vue's keyed render the single source of truth.
 */
let tagDragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

useSortable(
    () => (props.reorderable === true && props.disabled !== true ? tagList.value : null),
    [],
    {
        watchElement: true,
        draggable: "[data-oriel-tag]",
        animation: 150,
        onStart: (event: { item: HTMLElement }) => {
            tagDragOrigin = { item: event.item, nextSibling: event.item.nextSibling };
        },
        onUpdate: (event: { from: HTMLElement }) => {
            const parentElement = event.from;
            const order = Array.from(parentElement.querySelectorAll<HTMLElement>("[data-oriel-tag]"))
                .map((element) => element.textContent?.trim())
                .filter((text): text is string => text !== undefined && text !== "");

            if (tagDragOrigin !== null) {
                parentElement.insertBefore(tagDragOrigin.item, tagDragOrigin.nextSibling);
                tagDragOrigin = null;
            }

            // Reordered by identity against the model rather than by taking the
            // DOM's text: a chip's text node carries the prefix and suffix too,
            // and those are presentation that never belonged to the value.
            const reordered = order
                .map((text) => tags.value.find((tag) => text === `${props.tagPrefix ?? ""}${tag}${props.tagSuffix ?? ""}`))
                .filter((tag): tag is string => tag !== undefined);

            if (reordered.length === tags.value.length) {
                tags.value = reordered;
            }
        },
    },
);

function onKeydownCapture(event: KeyboardEvent): void {
    // A split key commits the typed text exactly as Enter does. Checked before
    // the Enter branch so a field declaring Enter among its keys cannot commit
    // twice.
    if (props.splitKeys?.includes(event.key) === true && !combo.roved.value) {
        event.preventDefault();
        event.stopImmediatePropagation();
        combo.commitFreeText();
        return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        combo.markRoved();
        return;
    }

    if (event.key === "Enter" && !combo.roved.value) {
        event.preventDefault();
        event.stopImmediatePropagation();
        combo.commitFreeText();
    }
}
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
        :error="hasError ? errors[0] : undefined"
        :errors="errors"
        :control-id="inputId"
        :slots="node?.slots"
    >
        <template #control="{ describedBy }">
            <ComboboxRoot
                v-model="tags"
                :open="isOpen"
                :multiple="true"
                :ignore-filter="true"
                :disabled="disabled"
                class="relative"
                @update:open="(value: boolean) => (isOpen = value)"
            >
                <ComboboxAnchor
                    :class="
                        cn(
                            'flex flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs transition-[color,box-shadow] outline-none',
                            'focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
                            hasError && 'border-destructive focus-within:ring-destructive/20 dark:focus-within:ring-destructive/40',
                            disabled && 'cursor-not-allowed opacity-50',
                        )
                    "
                    @keydown.capture="onKeydownCapture"
                >
                    <!-- as-child so the sortable container is a plain element
                         rather than a component instance: reading $el off one
                         inside a reactive getter makes Vue warn about
                         enumerating an instance's keys, and the DOM is
                         identical either way because reka merges onto the
                         child it is given. -->
                    <TagsInputRoot v-model="tags" as-child :delimiter="splitPattern" :add-on-paste="true" :disabled="disabled">
                    <div ref="tagList" class="flex flex-1 flex-wrap items-center gap-1.5">
                        <TagsInputItem
                            v-for="tag in tags"
                            :key="tag"
                            :value="tag"
                            data-oriel-tag
                            :class="cn('flex items-center rounded', chipClass, reorderable && !disabled && 'cursor-grab')"
                        >
                            <!-- The affixes are presentation and never reach the
                                 stored value, so they sit beside the text rather
                                 than inside it: TagsInputItemText renders the tag
                                 itself and nothing else. -->
                            <span v-if="tagPrefix" class="ps-2 text-sm" aria-hidden="true">{{ tagPrefix }}</span>
                            <TagsInputItemText :class="cn('py-0.5 text-sm', tagPrefix ? 'ps-0.5' : 'ps-2', tagSuffix ? 'pe-0.5' : 'pe-2')" />
                            <span v-if="tagSuffix" class="pe-2 text-sm" aria-hidden="true">{{ tagSuffix }}</span>
                            <TagsInputItemDelete :aria-label="removeLabel(tag)" class="mr-1 flex" />
                        </TagsInputItem>

                        <ComboboxInput v-model="query" as-child>
                            <TagsInputInput
                                :id="inputId"
                                ref="inputRef"
                                :placeholder="placeholder"
                                :aria-required="required || undefined"
                                :aria-invalid="hasError ? true : undefined"
                                :aria-describedby="describedBy"
                                class="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                            />
                        </ComboboxInput>
                    </div>
                    </TagsInputRoot>
                </ComboboxAnchor>

                <ComboboxContent
                    v-if="combo.listVisible.value"
                    position="popper"
                    :side-offset="4"
                    :aria-label="suggestionsLabel"
                    tabindex="0"
                    data-oriel-tag-listbox
                    :class="
                        cn(
                            'z-50 mt-1 max-h-64 w-max min-w-48 max-w-(--reka-combobox-content-available-width) overflow-y-auto p-1',
                            'rounded-md border bg-popover text-popover-foreground shadow-md',
                        )
                    "
                >
                    <ComboboxItem
                        v-for="option in combo.filteredOptions.value"
                        :key="option"
                        :value="option"
                        :data-oriel-tag-suggestion="option"
                        class="relative flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                    >
                        {{ option }}
                    </ComboboxItem>

                    <ComboboxEmpty class="px-2 py-1.5 text-sm text-muted-foreground">{{ noSuggestionsLabel }}</ComboboxEmpty>
                </ComboboxContent>
            </ComboboxRoot>
        </template>
    </OrielFieldFrame>
</template>
