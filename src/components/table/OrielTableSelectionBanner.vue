<script setup lang="ts">
import { computed } from "vue";
import { Button } from "@/components/ui/button";
import type { SelectionMode } from "../../composables/orielSelection";
import type { TableTr } from "../../lib/tableTranslations";

// The selection summary strip directly above the table (ADR-0020, ADR-0022): the
// live count on the left, and on the right the "Select all :total" offer plus the
// clear control. The parent mounts it only once a selection exists, so count is
// always at least one. In all mode the count reads "All :total selected" with an
// empty exclude set, the clear control reads "Deselect all", and the offer shows
// whenever not every matching record is selected (Filament eager). Templates are
// interpolated client side, the ADR-0019 D6 :count and ADR-0022 D6 :total
// precedents.
const props = defineProps<{
    count: number;
    total: number;
    mode: SelectionMode;
    allSelected: boolean;
    canSelectAll: boolean;
    selectAllMatching: () => void;
    clearSelection: () => void;
    tr: TableTr;
}>();

const selectedLabel = computed(() =>
    props.allSelected
        ? props.tr("allSelected", "All :total selected").replaceAll(":total", String(props.total))
        : props.tr("selectedCount", ":count selected").replaceAll(":count", String(props.count)),
);

const selectAllLabel = computed(() =>
    props.tr("selectAllMatching", "Select all :total").replaceAll(":total", String(props.total)),
);

// The clear control names the exit for the active mode: "Deselect all" leaves all
// mode, "Clear selection" empties an explicit selection. Both call the one clear.
const clearLabel = computed(() =>
    props.mode === "all" ? props.tr("deselectAll", "Deselect all") : props.tr("clearSelection", "Clear selection"),
);
</script>

<template>
    <div
        data-slot="table-selection"
        class="mb-2 flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm"
    >
        <span data-slot="table-selection-count" class="text-muted-foreground">{{ selectedLabel }}</span>
        <div class="flex items-center gap-1">
            <Button
                v-if="props.canSelectAll"
                variant="ghost"
                size="sm"
                data-slot="table-select-all-matching"
                @click="props.selectAllMatching"
            >
                {{ selectAllLabel }}
            </Button>
            <Button variant="ghost" size="sm" data-slot="table-clear-selection" @click="props.clearSelection">
                {{ clearLabel }}
            </Button>
        </div>
    </div>
</template>
