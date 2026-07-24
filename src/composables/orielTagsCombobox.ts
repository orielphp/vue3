import { computed, type ComputedRef, type Ref } from "vue";
import { useOptionsCombobox } from "@/composables/orielOptionsCombobox";

// The tags-specific face of the combobox decision logic (ADR-0027 D7 listbox
// amendment, generalized by ADR-0031 D4): string suggestions and the
// free-text commit stay here, while the rove tracking, list visibility, and
// filtering live in the shared useOptionsCombobox. The .vue owns the reka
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
    const combo = useOptionsCombobox({
        options: () => deps.suggestions().map((suggestion) => ({ value: suggestion, label: suggestion })),
        selectedValues: () => deps.tags.value,
        query: deps.query,
        showWhenEmpty: deps.showWhenEmpty,
        contains: deps.contains,
        excludeSelected: () => true,
    });

    const filteredOptions = computed<string[]>(() => combo.filteredOptions.value.map((option) => String(option.value)));

    // Free text is a tags behaviour (the elected Filament entry model), not a
    // combobox one: a plain Enter commits the typed text as a tag and clears
    // the query. The select's suggestion-only mode never calls this.
    function commitFreeText(): void {
        const value = deps.query.value.trim();

        if (value !== "" && !deps.tags.value.includes(value)) {
            deps.tags.value = [...deps.tags.value, value];
        }

        deps.query.value = "";
        combo.resetRove();
    }

    return {
        roved: combo.roved,
        hasSuggestions: combo.hasOptions,
        listVisible: combo.listVisible,
        filteredOptions,
        commitFreeText,
        markRoved: combo.markRoved,
        resetRove: combo.resetRove,
    };
}
