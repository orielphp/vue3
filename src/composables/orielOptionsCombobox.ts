import { computed, ref, type ComputedRef, type Ref } from "vue";

// The generalized combobox decision logic (ADR-0031 D4): the rove tracking,
// list visibility, and option filtering the tags combobox pioneered, lifted
// to {value, label} options so the select's combobox modes and the tags
// input share one implementation. useTagsCombobox wraps this with the
// free-text commit that is a tags concern; the select consumes it in
// suggestion-only mode. Kept out of the .vue files so it unit-tests without
// driving reka's portalled listbox through a headless DOM.
export interface ComboOption {
    value: string | number;
    label: string;
}

export interface OptionsComboboxDeps {
    // The browsable candidates: static options, or the current async results.
    options: () => readonly ComboOption[];
    // The currently selected values (one entry for a single select).
    selectedValues: () => ReadonlyArray<string | number>;
    // The combobox query, shared with reka's ComboboxInput.
    query: Ref<string>;
    // Whether an empty query still shows the whole list.
    showWhenEmpty: () => boolean;
    // reka's useFilter().contains: an empty query matches every option.
    contains: (label: string, query: string) => boolean;
    // Whether chosen options leave the list (a multi-select or tags hides
    // them; a single select keeps them visible and marks the selection).
    excludeSelected: () => boolean;
    // When set, a non-empty query means the list is served by the endpoint,
    // so the client-side filter must not also run (ADR-0031 D3).
    asyncActive?: () => boolean;
}

export interface OptionsCombobox {
    roved: Ref<boolean>;
    hasOptions: ComputedRef<boolean>;
    listVisible: ComputedRef<boolean>;
    filteredOptions: ComputedRef<ComboOption[]>;
    markRoved: () => void;
    resetRove: () => void;
}

export function useOptionsCombobox(deps: OptionsComboboxDeps): OptionsCombobox {
    // Roving is set true only by an explicit arrow key and reset on any
    // typing, so the consumer can tell a plain Enter from a roved Enter (the
    // conditional-Enter glue the tags amendment recorded).
    const roved = ref(false);

    const hasOptions = computed(() => deps.options().length > 0);

    const listVisible = computed(() => {
        if (deps.asyncActive?.() === true) {
            return true;
        }

        return hasOptions.value && (deps.showWhenEmpty() || deps.query.value.trim().length > 0);
    });

    const filteredOptions = computed<ComboOption[]>(() => {
        if (!listVisible.value) {
            return [];
        }

        const selected = deps.selectedValues();

        return deps.options().filter((option) => {
            if (deps.excludeSelected() && selected.includes(option.value)) {
                return false;
            }

            // Async results arrive already narrowed by the server, so the
            // client filter would double-filter them (a label the server
            // matched on a column the label does not show would vanish).
            if (deps.asyncActive?.() === true) {
                return true;
            }

            return deps.contains(option.label, deps.query.value);
        });
    });

    function markRoved(): void {
        roved.value = true;
    }

    function resetRove(): void {
        roved.value = false;
    }

    return { roved, hasOptions, listVisible, filteredOptions, markRoved, resetRove };
}
