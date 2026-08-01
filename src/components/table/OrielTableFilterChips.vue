<script setup lang="ts">
import { X } from "@lucide/vue";
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { filterFields, isFilterActive, type FilterFields, type TableFilterState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";

// The filter wire state and the composable mutators the chip row drives, plus
// the parent's string resolver. setFilter now takes a field map (ADR-0051
// D1/D4a, BREAKING), replacing the single string|null value.
const props = defineProps<{
    filters: TableFilterState[];
    setFilter: (name: string, fields: FilterFields) => void;
    clearFilters: () => void;
    tr: TableTr;
}>();

interface FilterChip {
    key: string;
    name: string;
    label: string;
    // Absent for a base filter, whose chip is the label alone.
    optionLabel?: string;
    // Set for one value of a multiple() filter: removing narrows to the rest.
    member?: string;
}

// One chip per active filter, labelled "{Filter label}: {Option label}" from
// the filter's field map (ADR-0051 D1/D4a). A multiple() filter renders one
// chip per selected `values` member with per-value removal, a recorded
// divergence from Filament's combined indicator (ADR-0030 D4); a ternary
// resolves its `value` field through its own true/false labels; a base
// filter's chip is its label alone. A filter carrying its own `schema` has no
// option vocabulary to look a label up in, so its chip reads the filter's
// label followed by its non-empty field values, joined readably.
const activeFilterChips = computed<FilterChip[]>(() =>
    props.filters.filter(isFilterActive).flatMap((filter): FilterChip[] => {
        const fields = filterFields(filter);

        if (filter.multiple === true) {
            const values = fields.values;
            const members = Array.isArray(values) ? values : [];

            return members.map((member) => ({
                key: `${filter.name}:${member}`,
                name: filter.name,
                label: filter.label,
                optionLabel: (filter.options ?? []).find((option) => option.value === member)?.label ?? member,
                member,
            }));
        }

        if (filter.type === "base") {
            return [{ key: filter.name, name: filter.name, label: filter.label }];
        }

        if (filter.type === "ternary") {
            const optionLabel = fields.value === "1" ? (filter.trueLabel ?? "Yes") : (filter.falseLabel ?? "No");

            return [{ key: filter.name, name: filter.name, label: filter.label, optionLabel }];
        }

        if (filter.schema !== undefined) {
            const parts = Object.values(fields).filter(
                (value): value is string => typeof value === "string" && value !== "",
            );

            return [{
                key: filter.name,
                name: filter.name,
                label: filter.label,
                optionLabel: parts.length > 0 ? parts.join(", ") : undefined,
            }];
        }

        const value = typeof fields.value === "string" ? fields.value : "";

        return [{
            key: filter.name,
            name: filter.name,
            label: filter.label,
            optionLabel: (filter.options ?? []).find((option) => option.value === value)?.label ?? value,
        }];
    }),
);

function chipText(chip: FilterChip): string {
    return chip.optionLabel === undefined ? chip.label : `${chip.label}: ${chip.optionLabel}`;
}

// Removing a multiple() chip narrows the filter to its remaining `values`
// members; any other chip clears its whole filter, an empty field map
// (ADR-0051 D1/D4a). Both return to page 1 through setFilter, and both apply
// immediately even under deferred filters: a chip removal is one complete
// intent (ADR-0030 D5). An empty `values` array is itself inactive
// (fieldsAreActive), so narrowing to zero members clears the filter exactly
// as it always did, with no separate null case to write here.
function removeChip(chip: FilterChip): void {
    if (chip.member === undefined) {
        props.setFilter(chip.name, {});

        return;
    }

    const filter = props.filters.find((candidate) => candidate.name === chip.name);
    const values = filter !== undefined ? filterFields(filter).values : undefined;
    const remaining = (Array.isArray(values) ? values : []).filter((member) => member !== chip.member);

    props.setFilter(chip.name, { values: remaining });
}

// The accessible label for a chip's remove control, interpolating the localized
// "Remove :label filter" template with the chip's text.
function removeFilterAria(chip: FilterChip): string {
    return props.tr("removeFilter", "Remove :label filter").replace(":label", chipText(chip));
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
            :key="chip.key"
            variant="secondary"
            class="gap-1 pr-1"
            data-slot="table-filter-chip"
        >
            <span>{{ chipText(chip) }}</span>
            <button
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
            variant="ghost"
            size="sm"
            data-slot="table-clear-filters"
            @click="props.clearFilters"
        >
            {{ props.tr('clearFilters', 'Clear filters') }}
        </Button>
    </div>
</template>
