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
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { TagsInputItem, TagsInputItemDelete, TagsInputItemText } from "@/components/ui/tags-input";
import { useRevertingSortable } from "@/composables/orielRevertingSortable";
import { useTagsCombobox } from "@/composables/orielTagsCombobox";
import { useOrielField } from "@/composables/orielForm";
import { cn } from "@/lib/utils";
import { isQuietFocus } from "@/lib/quietFocus";
import { tagSurfaceClass } from "@/lib/colorVariant";
import { tagSplitDelimiter } from "@/lib/tagSplit";

// Free-text tags with autocomplete; the value is always an array of strings. suggestions() appear
// as a filtered listbox anchored to the input (a hand-assembled reka Combobox and TagsInput
// composition, since the shadcn wrapper's InputGroup shape does not fit tags). Enter or comma
// commit the typed text; Enter after arrowing into the list commits the highlighted suggestion; a
// click commits one too. Child-key errors (tags.1) aggregate under the field.
//
// showSuggestionsWhenEmpty defaults to true and is emitted only as false. Vue coerces an absent
// boolean prop to false, so withDefaults restores browse-all.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & OrielAffixProps & {
        placeholder?: string;
        suggestions?: string[];
        default?: string[];
        translations?: { remove?: string; suggestions?: string; no_suggestions?: string };
        showSuggestionsWhenEmpty?: boolean;
        // splitKeys are key names as event.key reports them, v5's vocabulary; the paste split
        // derives its pattern from the same list, as in v5.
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

// The one shared value model: ComboboxRoot and TagsInputRoot both bind it, so a suggestion pick
// and a free-text add land in the same array. Writing through it re-validates a live field.
const tags = computed<string[]>({
    get: () => (Array.isArray(model.value) ? model.value : []),
    set: (value) => {
        model.value = value;
        if (props.live) {
            validate();
        }
    },
});

// The combobox query, shared with reka's ComboboxInput.
const query = ref("");
const { contains } = useFilter({ sensitivity: "base" });

// The open state is controlled so the list opens on focus for browse-all (reka's openOnFocus does
// not reach the input through the as-child composition). reka's own decisions are mirrored through
// @update:open, so its blur-race carve-out and close-on-select and Escape are kept.
const isOpen = ref(false);

function openWhenBrowseAll(event: Event): void {
    if (combo.hasSuggestions.value && props.showSuggestionsWhenEmpty && !isQuietFocus(event)) {
        isOpen.value = true;
    }
}

// A native focus and click listener on the actual input, because reka's openOnFocus and a
// forwarded @focusin both fail to reach it through the as-child chain. The input is held by a
// template ref on the inner element rather than looked up in the document: `useId()` is unique per
// app instance, so two Oriel apps on one page mint the same id.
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

// Typing resets roving so a later plain Enter commits free text again; any commit clears the
// query.
watch(query, () => combo.resetRove());

const suggestionsLabel = computed(() => props.translations?.suggestions ?? "Suggestions");
const noSuggestionsLabel = computed(() => props.translations?.no_suggestions ?? "No matching suggestions");

function removeLabel(tag: string): string {
    return (props.translations?.remove ?? "Remove :label").replaceAll(":label", tag);
}

const chipClass = computed(() => tagSurfaceClass(props.color));

/*
 * v5 uses one list for two jobs: the keys that commit on keydown, and, escaped and joined, the
 * pattern that splits pasted text. reka's TagsInputRoot takes a single `delimiter`, so the list
 * becomes a RegExp for pasting while the keydown half stays in this component's capture handler.
 * Absent, the delimiter is the comma.
 */
const splitPattern = computed(() => tagSplitDelimiter(props.splitKeys));

/*
 * reka commits the field when an input event's data matches its delimiter, and a paste's data is
 * the whole pasted text, so an unanchored pattern let reka take a paste as one tag with its first
 * delimiter removed before onPasted could split it. Anchored, it matches a single typed key only.
 */
const rekaDelimiter = computed(() => (typeof splitPattern.value === "string" ? splitPattern.value : new RegExp(`^(?:${splitPattern.value.source})$`)));

const tagList = ref<HTMLElement | null>(null);

/*
 * The stored array is the order, so a drag writes the field's own value.
 *
 * Bound as the Repeater binds its own: a getter returning null when reordering is off, plus
 * watchElement, since useSortable otherwise binds once at mount or never.
 */
useRevertingSortable(() => (props.reorderable === true && props.disabled !== true ? tagList.value : null), {
    watchElement: true,
    draggable: "[data-oriel-tag]",
    readOrder: (parent) =>
        Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-tag]"))
            .map((element) => element.textContent?.trim())
            .filter((text): text is string => text !== undefined && text !== ""),
    onReorder: (order) => {
        // Reordered by identity against the model rather than the DOM's text, which carries the
        // prefix and suffix too.
        const reordered = order
            .map((text) => tags.value.find((tag) => text === `${props.tagPrefix ?? ""}${tag}${props.tagSuffix ?? ""}`))
            .filter((tag): tag is string => tag !== undefined);

        if (reordered.length === tags.value.length) {
            tags.value = reordered;
        }
    },
});

/*
 * v5 lets a paste land and then splits the field's text into tags. reka's addOnPaste cancels the
 * paste event instead, which blocks paste for anything checking it (Lighthouse's
 * paste-preventing-inputs). The split waits a tick so the combobox has taken the pasted text first.
 */
async function onPasted(event: Event): Promise<void> {
    if ((event as InputEvent).inputType !== "insertFromPaste") {
        return;
    }

    const pasted = (event.target as HTMLInputElement).value;

    await nextTick();

    for (const part of pasted.split(splitPattern.value)) {
        query.value = part;
        combo.commitFreeText();
    }
}

// The conditional-Enter handler, attached in the capture phase on the anchor so it runs before
// reka's keydown handlers on the input: a plain Enter commits free text and stops reka taking the
// auto-highlighted suggestion, while a roved Enter propagates so reka commits the highlight. Arrow
// keys only mark roving, then propagate.
function onKeydownCapture(event: KeyboardEvent): void {
    // A split key commits the typed text as Enter does, checked before the Enter branch so a field
    // declaring Enter among its keys cannot commit twice. Tab on an empty input moves focus on, a
    // deliberate divergence from v5, which would trap the keyboard in the field.
    if (event.key === "Tab" && query.value.trim() === "") {
        return;
    }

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
        :inline-label="inlineLabel"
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
        :autofocus="autofocus"
        :slots="node?.slots"
    >
        <template #control="{ describedBy }">
            <OrielAffixes
                :slots="node?.slots"
                :prefix="prefix"
                :suffix="suffix"
                :prefix-icon="prefixIcon"
                :suffix-icon="suffixIcon"
                :prefix-icon-color="prefixIconColor"
                :suffix-icon-color="suffixIconColor"
            >
                <ComboboxRoot
                    v-model="tags"
                    :open="isOpen && combo.listVisible.value"
                    :multiple="true"
                    :ignore-filter="true"
                    :disabled="disabled"
                    class="relative"
                    @update:open="(value: boolean) => (isOpen = value)"
                >
                    <ComboboxAnchor
                        data-affix-control="grow"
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
                        <!--
                          as-child so the sortable container is a plain element rather than a
                          component instance: reading $el off one inside a reactive getter makes Vue
                          warn about enumerating an instance's keys, and reka merges onto the child,
                          so the DOM is identical. The ref is a function because a string ref here
                          is cleared after the first re-render when the template compiles outside
                          inline mode (the dev and test builds), which left the drag unbound there.
                        -->
                        <TagsInputRoot v-model="tags" as-child :delimiter="rekaDelimiter" :disabled="disabled">
                        <div :ref="(element) => (tagList = element as HTMLElement | null)" class="flex flex-1 flex-wrap items-center gap-1.5">
                            <TagsInputItem
                                v-for="tag in tags"
                                :key="tag"
                                :value="tag"
                                data-oriel-tag
                                :class="cn('flex items-center rounded', chipClass, reorderable && !disabled && 'cursor-grab')"
                            >
                                <!--
                                  The affixes are presentation and never reach the stored value, so
                                  they sit beside the text: TagsInputItemText renders the tag alone.
                                -->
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
                                    v-bind="extraInputAttributes"
                                    class="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                                    @input="onPasted"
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
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
