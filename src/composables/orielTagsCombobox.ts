import { computed, ref, type ComputedRef, type Ref } from "vue";

// The decision logic behind the tags combobox (ADR-0027 D7 listbox amendment,
// 2026-07-19), kept out of the .vue so it can be unit-tested without driving
// reka's portalled listbox through a headless DOM. The .vue owns the reka
// composition and forwards keyboard intent here.
export interface TagsComboboxDeps {
    // The configured suggestion candidates.
    suggestions: () => readonly string[];
    // The shared tag model (reka's ComboboxRoot and TagsInputRoot both bind it).
    tags: Ref<string[]>;
    // The combobox query, shared with reka's ComboboxInput.
    query: Ref<string>;
    // Whether an empty query still shows the whole list (the showSuggestionsWhenEmpty wire prop).
    showWhenEmpty: () => boolean;
    // reka's useFilter().contains: an empty query matches every option.
    contains: (option: string, query: string) => boolean;
}

export interface TagsCombobox {
    roved: Ref<boolean>;
    hasSuggestions: ComputedRef<boolean>;
    listVisible: ComputedRef<boolean>;
    filteredOptions: ComputedRef<string[]>;
    commitFreeText: () => void;
    markRoved: () => void;
    resetRove: () => void;
}

export function useTagsCombobox(deps: TagsComboboxDeps): TagsCombobox {
    // Roving is set true only by an explicit arrow key and reset on any typing,
    // so a plain Enter commits free text while a roved Enter takes the
    // highlighted suggestion (reka owns that path). This is the conditional-Enter
    // glue the ADR flagged as the accepted cost of preserving free text.
    const roved = ref(false);

    const hasSuggestions = computed(() => deps.suggestions().length > 0);

    const listVisible = computed(() => hasSuggestions.value && (deps.showWhenEmpty() || deps.query.value.trim().length > 0));

    const filteredOptions = computed<string[]>(() => {
        if (!listVisible.value) {
            return [];
        }

        return deps.suggestions().filter((option) => !deps.tags.value.includes(option) && deps.contains(option, deps.query.value));
    });

    function commitFreeText(): void {
        const value = deps.query.value.trim();

        if (value !== "" && !deps.tags.value.includes(value)) {
            deps.tags.value = [...deps.tags.value, value];
        }

        deps.query.value = "";
        roved.value = false;
    }

    function markRoved(): void {
        roved.value = true;
    }

    function resetRove(): void {
        roved.value = false;
    }

    return { roved, hasSuggestions, listVisible, filteredOptions, commitFreeText, markRoved, resetRove };
}
