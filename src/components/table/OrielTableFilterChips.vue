<script setup lang="ts">
import { X } from "@lucide/vue";
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { TableFilterState } from "../../composables/orielTableState";
import type { TableTr } from "../../lib/tableTranslations";

// The filter wire state and the composable mutators the chip row drives, plus
// the parent's string resolver.
const props = defineProps<{
    filters: TableFilterState[];
    setFilter: (name: string, value: string | null) => void;
    clearFilters: () => void;
    tr: TableTr;
}>();

// One chip per active filter, labelled "{Filter label}: {Option label}" from
// the filter object already on the wire (ADR-0012 amendment A2).
const activeFilterChips = computed(() =>
    props.filters
        .filter((filter) => (filter.value ?? "") !== "")
        .map((filter) => ({
            name: filter.name,
            label: filter.label,
            optionLabel: filter.options.find((option) => option.value === filter.value)?.label ?? filter.value ?? "",
        })),
);

// The accessible label for a chip's remove control, interpolating the localized
// "Remove :label filter" template with the chip's text.
function removeFilterAria(chip: { label: string; optionLabel: string }): string {
    return props.tr("removeFilter", "Remove :label filter").replace(":label", `${chip.label}: ${chip.optionLabel}`);
}
</script>

<template>
    <div
        v-if="activeFilterChips.length > 0"
        class="flex flex-wrap items-center gap-2 pb-4"
        data-slot="table-active-filters"
    >
        <Badge
            v-for="chip in activeFilterChips"
            :key="chip.name"
            variant="secondary"
            class="gap-1 pr-1"
            data-slot="table-filter-chip"
        >
            <span>{{ chip.label }}: {{ chip.optionLabel }}</span>
            <button
                type="button"
                class="ml-0.5 inline-flex size-4 items-center justify-center rounded-full hover:bg-muted-foreground/20"
                :aria-label="removeFilterAria(chip)"
                data-slot="table-filter-chip-remove"
                @click="props.setFilter(chip.name, null)"
            >
                <X class="size-3" />
            </button>
        </Badge>
        <Button
            variant="ghost"
            size="sm"
            data-slot="table-clear-filters"
            @click="props.clearFilters"
        >
            {{ props.tr('clearFilters', 'Clear filters') }}
        </Button>
    </div>
</template>
