<script setup lang="ts">
import { X } from "@lucide/vue";
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { filterFields, type FilterFields, type TableFilterIndicator, type TableFilterState } from "@/composables/orielTableState";
import { surfaceColor } from "@/lib/colorVariant";
import type { WireNode } from "@/lib/ruleTree";
import type { TableTr } from "@/lib/tableTranslations";

// The filter wire state and the composable mutators the chip row drives, plus
// the parent's string resolver.
const props = defineProps<{
    filters: TableFilterState[];
    setFilter: (name: string, fields: FilterFields) => void;
    clearFilters: () => void;
    tr: TableTr;
}>();

interface FilterChip {
    key: string;
    filter: TableFilterState;
    indicator: TableFilterIndicator;
}

// The server writes every chip (ADR-0097 D2, BREAKING): this row renders each
// applied filter's `indicators` as they arrive and derives nothing. What a chip
// says, whether it can be removed and which field removing it clears are all
// decided where the options, relationship titles and closures live.
const chips = computed<FilterChip[]>(() =>
    props.filters.flatMap((filter) =>
        (filter.indicators ?? []).map((indicator, index) => ({
            key: `${filter.name}:${indicator.removeField ?? index}`,
            filter,
            indicator,
        })),
    ),
);

// v5 draws its remove-all only while some chip can be removed.
const anyRemovable = computed(() => chips.value.some((chip) => chip.indicator.removable !== false));

// An uncoloured chip keeps the neutral chip it has always been; a colour rides
// the shared badge vocabulary.
function chipSurface(chip: FilterChip) {
    return chip.indicator.color === undefined ? { variant: "secondary" as const, class: "" } : surfaceColor(chip.indicator.color, "filter chip");
}

// No removeField clears the whole filter. A query builder's names a top-level
// rule, which is spliced out and the rest written back whole. Anything else
// names one field of the filter's map, which is dropped. Every removal applies
// at once, even under deferred filters, because it is one complete intent
// (ADR-0030 D5).
function removeChip(chip: FilterChip): void {
    const { filter, indicator } = chip;

    if (indicator.removeField === undefined) {
        props.setFilter(filter.name, {});

        return;
    }

    const fields = filterFields(filter);

    if (filter.type === "query-builder") {
        const rules = Array.isArray(fields.rules) ? (fields.rules as WireNode[]) : [];

        props.setFilter(filter.name, { rules: rules.filter((_, index) => String(index) !== indicator.removeField) });

        return;
    }

    delete fields[indicator.removeField];
    props.setFilter(filter.name, fields);
}

function removeFilterAria(chip: FilterChip): string {
    return props.tr("removeFilter", "Remove :label filter").replace(":label", chip.indicator.label);
}
</script>

<template>
    <div
        v-if="chips.length > 0"
        class="flex flex-wrap items-center gap-2 pb-4"
        data-slot="table-active-filters"
    >
        <Badge
            v-for="chip in chips"
            :key="chip.key"
            :variant="chipSurface(chip).variant"
            :class="['gap-1', chip.indicator.removable === false ? '' : 'pr-1', chipSurface(chip).class]"
            data-slot="table-filter-chip"
            :data-filter-chip="chip.key"
        >
            <span>{{ chip.indicator.label }}</span>
            <button
                v-if="chip.indicator.removable !== false"
                type="button"
                class="ml-0.5 inline-flex size-4 items-center justify-center rounded-full hover:bg-muted-foreground/20"
                :aria-label="removeFilterAria(chip)"
                data-slot="table-filter-chip-remove"
                @click="removeChip(chip)"
            >
                <X class="size-3" />
            </button>
        </Badge>
        <Button
            v-if="anyRemovable"
            variant="ghost"
            size="sm"
            data-slot="table-clear-filters"
            @click="props.clearFilters"
        >
            {{ props.tr('clearFilters', 'Clear filters') }}
        </Button>
    </div>
</template>
