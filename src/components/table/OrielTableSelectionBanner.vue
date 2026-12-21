<script setup lang="ts">
import { computed } from "vue";
import { Button } from "@/components/ui/button";
import type { SelectionMode } from "@/composables/orielSelection";
import type { TableTr } from "@/lib/tableTranslations";

// The selection summary strip above the table: the live count on the left, and on the right the
// "Select all :total" offer plus the clear control. Mounted only once a selection exists. In all
// mode the count reads "All :total selected" with an empty exclude set, and the offer shows
// whenever not every matching record is selected. Templates are interpolated client side.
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

// The clear control always reads "Clear selection", in both modes, so the wording never shifts as
// the selection grows; v5 uses mode-specific copy.
const clearLabel = computed(() => props.tr("clearSelection", "Clear selection"));
</script>

<template>
    <div
        data-slot="table-selection"
        class="mb-2 flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm"
    >
        <span data-slot="table-selection-count" class="text-muted-foreground">{{ selectedLabel }}</span>
        <div class="flex items-center gap-1">
            <div v-if="$slots['selection-actions-before']" class="contents" data-slot="table-region" data-region="selection-actions-before"><slot name="selection-actions-before" /></div>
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
            <div v-if="$slots['selection-actions-after']" class="contents" data-slot="table-region" data-region="selection-actions-after"><slot name="selection-actions-after" /></div>
        </div>
    </div>
</template>
