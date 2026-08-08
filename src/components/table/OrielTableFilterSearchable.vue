<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { useFilter } from "reka-ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAsyncOptions } from "@/composables/orielAsyncOptions";
import type { ComboOption } from "@/composables/orielOptionsCombobox";
import type { TableFilterState } from "@/composables/orielTableState";
import { cn } from "@/lib/utils";

// A searchable select filter's popover control (ADR-0031 D7): the combobox
// pattern hand-composed inside the filters popover — a filter input over the
// option list — because nesting reka's portalled Combobox inside the open
// PopoverContent would fight two focus scopes. Static and relationship
// options filter client-side; an optionsUrl serves typed queries with the
// same debounce, loading, and no-results chrome as the form-side select
// (min-chars 1: an empty query lists the wire options). A multiple filter
// keeps its checkbox rows; a single filter renders press-button rows where
// pressing the selected row clears it.
const props = defineProps<{
    filter: TableFilterState;
    // A single filter's pending is a string (the `value` field); a multiple()
    // filter's is a real array (the `values` field, ADR-0051 D4a, retiring the
    // ADR-0030 D4 comma convention this used to split/join). Which field name
    // either resolves to is the caller's concern, not this component's.
    //
    // Narrower than FilterFieldValue on purpose since ADR-0054 widened that:
    // an option combobox's value is a scalar or a list of them and never a rule
    // tree, so it says so here rather than accepting one and branching it away.
    pending: string | string[] | null;
    setPending: (value: string | string[] | null) => void;
    searchPrompt: string;
    loadingLabel: string;
    noResultsLabel: string;
    noOptionsLabel: string;
}>();

const listId = useId();
const query = ref("");
const { contains } = useFilter({ sensitivity: "base" });

const async = useAsyncOptions({
    url: () => props.filter.optionsUrl,
    query,
    debounceMs: () => 1000,
});

const staticOptions = computed<ComboOption[]>(() => props.filter.options ?? []);

const displayOptions = computed<ComboOption[]>(() => {
    if (async.active.value) {
        return async.results.value;
    }

    return staticOptions.value.filter((option) => contains(option.label, query.value));
});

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

    return props.filter.optionsUrl !== undefined ? "search-prompt" : "no-options";
});

// A multiple() filter's pending members, read directly off the real array
// field (ADR-0051 D4a): no more splitting a joined string, which is also what
// stops a comma inside an option value (now legal, per the same amendment)
// from being misread as a separator.
const pendingMembers = computed<string[]>(() => (Array.isArray(props.pending) ? props.pending : []));

function toggleMember(member: string, checked: boolean): void {
    const members = pendingMembers.value.filter((candidate) => candidate !== member);

    if (checked) {
        members.push(member);
    }

    props.setPending(members.length > 0 ? members : null);
}

function pressSingle(value: string): void {
    props.setPending(props.pending === value ? null : value);
}
</script>

<template>
    <div class="flex flex-col gap-1.5" data-oriel-filter-searchable>
        <span :id="listId" class="text-sm font-medium">{{ filter.label }}</span>
        <Input
            :model-value="query"
            type="search"
            :placeholder="searchPrompt"
            :aria-label="`${filter.label} — ${searchPrompt}`"
            data-oriel-filter-search-input
            class="h-8"
            @update:model-value="(value) => (query = String(value))"
        />

        <div
            class="max-h-48 overflow-y-auto"
            tabindex="0"
            role="group"
            :aria-labelledby="listId"
            data-oriel-filter-option-list
        >
            <div v-if="listState === 'loading'" data-oriel-filter-loading class="px-1 py-1 text-sm text-foreground/75">
                {{ loadingLabel }}
            </div>
            <div v-else-if="listState === 'search-prompt'" data-oriel-filter-search-prompt class="px-1 py-1 text-sm text-foreground/75">
                {{ searchPrompt }}
            </div>
            <div v-else-if="listState === 'no-options'" data-oriel-filter-no-options class="px-1 py-1 text-sm text-foreground/75">
                {{ noOptionsLabel }}
            </div>
            <div v-else-if="listState === 'no-results'" data-oriel-filter-no-results class="px-1 py-1 text-sm text-foreground/75">
                {{ noResultsLabel }}
            </div>

            <template v-if="filter.multiple">
                <label
                    v-for="option in displayOptions"
                    :key="String(option.value)"
                    class="flex items-center gap-2 px-1 py-1 text-sm"
                >
                    <Checkbox
                        :model-value="pendingMembers.includes(String(option.value))"
                        data-slot="table-filter-member"
                        @update:model-value="(checked) => toggleMember(String(option.value), checked === true)"
                    />
                    <span>{{ option.label }}</span>
                </label>
            </template>
            <template v-else>
                <button
                    v-for="option in displayOptions"
                    :key="String(option.value)"
                    type="button"
                    :aria-pressed="pending === String(option.value)"
                    :data-oriel-filter-option="String(option.value)"
                    :class="
                        cn(
                            'flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground',
                            pending === String(option.value) && 'bg-accent font-medium',
                        )
                    "
                    @click="pressSingle(String(option.value))"
                >
                    {{ option.label }}
                </button>
            </template>
        </div>
    </div>
</template>
