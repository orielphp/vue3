import { computed, ref, type ComputedRef, type Ref } from "vue";

// The shared combobox decision logic: rove tracking, list visibility and option filtering over
// {value, label} options, shared by the select's combobox modes and the tags input.
// useTagsCombobox wraps it with the tags free-text commit; the select uses it suggestion-only.
// Kept out of the .vue files so it unit-tests without driving reka's portalled listbox.
export interface ComboOption {
    value: string | number | bigint;
    label: string;
    /** Listed but not pickable, v5's `disableOptionWhen()`. Positive-only. */
    disabled?: boolean;
}

export interface OptionsComboboxDeps {
    // The browsable candidates: static options, or the current async results.
    options: () => readonly ComboOption[];
    // The selected values (one entry for a single select).
    selectedValues: () => ReadonlyArray<string | number | bigint>;
    // The combobox query, shared with reka's ComboboxInput.
    query: Ref<string>;
    // Whether an empty query still shows the whole list.
    showWhenEmpty: () => boolean;
    // reka's useFilter().contains: an empty query matches every option.
    contains: (label: string, query: string) => boolean;
    // Whether chosen options leave the list: a multi-select or tags hides them; a single select
    // keeps them and marks the selection.
    excludeSelected: () => boolean;
    // When set, a non-empty query means the endpoint serves the list, so the client filter must
    // not also run.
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
    // Roving is set only by an explicit arrow key and reset on any typing, so the consumer can
    // tell a plain Enter from a roved one.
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

            // Async results arrive narrowed by the server, so filtering them again would drop a
            // match the server made on a column the label does not show.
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
