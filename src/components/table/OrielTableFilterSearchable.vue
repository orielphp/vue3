<script setup lang="ts">
import { computed, onMounted, ref, useId } from "vue";
import { useFilter } from "reka-ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAsyncOptions } from "@/composables/orielAsyncOptions";
import { orielErrorMessages } from "@/composables/orielErrors";
import type { ComboOption } from "@/composables/orielOptionsCombobox";
import type { TableFilterState } from "@/composables/orielTableState";
import { cn } from "@/lib/utils";

// A searchable select filter's popover control: the combobox pattern hand-composed inside the
// filters popover, a filter input over the option list, because reka's portalled Combobox inside
// the open PopoverContent would fight two focus scopes. Static and relationship options filter
// client side; an optionsUrl serves typed queries with the form select's debounce, loading and
// no-results chrome (an empty query lists the wire options). A multiple filter keeps its checkbox
// rows; a single one renders press-button rows where pressing the selected row clears it.
const props = defineProps<{
    filter: TableFilterState;
    // A single filter's pending value is a string (the `value` field); a multiple() filter's is a
    // real array (the `values` field). Which field name each resolves to is the caller's concern.
    // Narrower than FilterFieldValue: an option combobox's value is a scalar or a list of them,
    // never a rule tree.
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
    // The filter's lazy mode, through the composable and flag the form select uses.
    lazy: () => props.filter.lazyOptions === true,
});

// A lazy filter has no embedded list, so its unsearched first page is fetched when the list
// becomes visible, which is this component's mount: in the dropdown and popover placements reka
// unmounts closed PopoverContent, so nothing is asked until the filters open; in the inline
// placements the list paints on page load, so its first page is fetched then, since an
// always-visible list that stays empty until someone types is a different control. The composable
// dedupes either way.
onMounted(() => async.open());

const staticOptions = computed<ComboOption[]>(() => props.filter.options ?? []);

const displayOptions = computed<ComboOption[]>(() => {
    if (async.active.value) {
        return withSelected(async.results.value);
    }

    return withSelected(staticOptions.value.filter((option) => contains(option.label, query.value)));
});

// The applied value's own pair, kept in the list: a lazy filter's first page need not contain the
// applied option (an optionsLimit past it, a search that moved on), and a reader reopening the
// filters must see which one is chosen. Only while unsearched; once a term is typed the list
// answers that term.
function withSelected(options: ComboOption[]): ComboOption[] {
    const selected = props.filter.selectedOptions ?? [];

    if (selected.length === 0 || query.value.trim().length > 0) {
        return options;
    }

    const present = new Set(options.map((option) => String(option.value)));

    return [...selected.filter((option) => !present.has(String(option.value))), ...options];
}

// Read only when drawn: the shared strings live on the page's oriel bag.
const throttledLabel = computed(() => orielErrorMessages().throttled);

const listState = computed<"loading" | "throttled" | "no-results" | "search-prompt" | "no-options" | "options">(() => {
    // The lazy arm reads `loading` without `active`, because `active` turns true only once the
    // first page lands; otherwise a lazy filter would show "start typing" while its own opening
    // request is in flight.
    if (async.loading.value && (async.active.value || props.filter.lazyOptions === true)) {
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

    return props.filter.optionsUrl !== undefined ? "search-prompt" : "no-options";
});

// A multiple() filter's pending members, read off the real array field, so a comma inside an
// option value is never misread as a separator.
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
    <!--
      The root carries its filter's name: one popover can hold two searchable filters, and without
      it every option row and input matches both, so a test cannot say which list it reads.
    -->
    <div class="flex flex-col gap-1.5" data-oriel-filter-searchable :data-oriel-filter-searchable-for="props.filter.name">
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
            <div v-else-if="listState === 'throttled'" data-oriel-filter-throttled class="px-1 py-1 text-sm text-foreground/75">
                {{ throttledLabel }}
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
                            'flex w-full items-center rounded-sm px-2 py-1.5 text-start text-sm hover:bg-accent hover:text-accent-foreground',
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
