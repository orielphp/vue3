<script setup lang="ts">
import { computed, watchEffect } from "vue";
import { TableFooter } from "@/components/ui/table";
import { useStacked } from "@/composables/orielStacked";
import { isDev } from "@/protocol";
import type { TableSummaryRow } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";
import OrielTableSummaryRow from "./OrielTableSummaryRow.vue";


interface SummaryColumn {
    key: string;
    label?: string;
    align?: string;
}

const props = defineProps<{
    rows: TableSummaryRow[];
    /** The current visible order, so hiding and reordering move a summary for free. */
    columns: SummaryColumn[];
    hasSelection: boolean;
    hasRecordActions: boolean;
    // Two booleans rather than the enum: the footer needs only which side the actions spacer goes,
    // and the parent resolved the mode default.
    actionsBeforeCells: boolean;
    actionsBeforeColumns: boolean;
    tr: TableTr;
}>();

const stacked = useStacked();

/**
 * The dev warning for a summarized first visible column (see the row's sharedEntries()), raised
 * from an effect here rather than a function the template calls, which would fire per row per
 * render.
 */
watchEffect(() => {
    const first = props.columns[0];

    // Stacked, the heading and a value never share a cell, so there is nothing to warn about.
    if (!isDev() || first === undefined || stacked.value) {
        return;
    }

    if (props.rows.some((row) => row.values[first.key] !== undefined)) {
        console.warn(
            `[oriel] The summarized column "${first.key}" is first in the visible order, where the summary heading sits; rendering both in one cell.`,
        );
    }
});

const regionLabel = computed(() => props.tr("summary", "Summary"));
</script>

<template>
    <TableFooter v-if="rows.length > 0" :aria-label="regionLabel" :class="stacked ? 'block' : undefined" data-slot="table-summary">
        <OrielTableSummaryRow
            v-for="row in rows"
            :key="row.heading"
            :row="row"
            :columns="columns"
            :has-selection="hasSelection"
            :has-record-actions="hasRecordActions"
            :actions-before-cells="actionsBeforeCells"
            :actions-before-columns="actionsBeforeColumns"
            :data-oriel-summary-row="row.heading"
        />
    </TableFooter>
</template>
