<script setup lang="ts">
import { ref, watch } from "vue";
import { Input } from "@/components/ui/input";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * One search input for one column (ADR-0051 D3), mounted once per
 * individuallySearchable column inside OrielTable's column-search <tr>.
 * Seeded from the applied term and written through the composable's own
 * debounced setColumnSearch (orielTableState.ts), so typing here shares the
 * exact same debounce and navigate() path the global search box already
 * uses.
 *
 * ACCESSIBILITY DIVERGENCE from Filament v5, deliberate (ADR-0051, doctrine:
 * parity is the floor, not the ceiling): v5 gives every column's input the
 * SAME generic sr-only label (`filament-tables::table.fields.search.label`,
 * literally "Search"), so a table with three individually searchable columns
 * presents three controls that all read "Search" to assistive tech. This
 * input's accessible name instead composes the existing `search`
 * translation's own shell ("Search") with the column's own label —
 * `${tr('search', 'Search')} ${columnLabel}` — so "Search Name" and "Search
 * Email" read as two distinct controls rather than indistinguishable ones.
 * No new translation key: the shell is the same `search` entry the global
 * search box already resolves through `tr`.
 *
 * The name rides `aria-label` alone (matching the global search box's own
 * pattern in OrielTableToolbar.vue), never alongside a visible or sr-only
 * label element on the same input: the vendored `Input` sets no aria-label
 * of its own, so nothing here can repeat the reka pagination gotcha (ADR-0020)
 * where a vendored primitive's own hardcoded aria-label silently wins over an
 * sr-only slot — there is no second name-bearing node in this markup for an
 * aria-label to race against.
 */
const props = defineProps<{
    columnKey: string;
    columnLabel: string;
    term: string;
    tr: TableTr;
    setColumnSearch: (key: string, term: string) => void;
}>();

// Seeded from the applied term and resynced whenever the server returns a new
// one, mirroring the global search box's own searchTerm ref in
// OrielTableToolbar.vue.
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
