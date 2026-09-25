<script setup lang="ts">
import { ref, watch } from "vue";
import { Input } from "@/components/ui/input";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * One search input for one column, mounted per individuallySearchable column in OrielTable's
 * column-search row. Seeded from the applied term and written through the composable's debounced
 * setColumnSearch, the same debounce and navigate() path as the global search box.
 *
 * A deliberate accessibility divergence: v5 gives every column's input the same sr-only label,
 * "Search", so three searchable columns read as three identical controls. Here the name composes
 * the `search` translation with the column's label, "Search Name" and "Search Email", with no new
 * translation key.
 *
 * The name rides `aria-label` alone, as on the global search box; the vendored `Input` sets no
 * aria-label of its own, so no other name-bearing node can compete with it.
 */
const props = defineProps<{
    columnKey: string;
    columnLabel: string;
    term: string;
    tr: TableTr;
    setColumnSearch: (key: string, term: string) => void;
}>();

// Seeded from the applied term and resynced when the server returns a new one, as the global
// search box's searchTerm is.
const value = ref(props.term);

watch(
    () => props.term,
    (next) => {
        value.value = next;
    },
);

function onInput(next: string | number): void {
    value.value = String(next);
    props.setColumnSearch(props.columnKey, String(next));
}
</script>

<template>
    <Input
        :model-value="value"
        type="search"
        :aria-label="`${props.tr('search', 'Search')} ${props.columnLabel}`"
        :placeholder="props.tr('search', 'Search')"
        class="h-8 w-full"
        :data-slot="`table-column-search-${props.columnKey}`"
        @update:model-value="onInput"
    />
</template>
