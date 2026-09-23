<script setup lang="ts">
import { computed, watchEffect } from "vue";
import { TableFooter } from "@/components/ui/table";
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
    /** The CURRENT visible order, so hide and reorder move a summary for free. */
    columns: SummaryColumn[];
    hasSelection: boolean;
    hasRecordActions: boolean;
    // ADR-0071's RecordActionsPosition, as two booleans rather than the enum:
    // the footer only ever needs to know WHICH SIDE the actions spacer goes,
    // and the parent has already resolved the mode default.
    actionsBeforeCells: boolean;
    actionsBeforeColumns: boolean;
    tr: TableTr;
}>();

/**
 * The dev warning for a summarized first visible column (see the row's
 * sharedEntries()), raised from an effect here rather than from the row.
 * Warning inside a function the template calls would fire once per row per
 * render pass, so a two-row footer would spam the console on every reactive
 * update; this fires once per change of the condition.
 */
watchEffect(() => {
    const first = props.columns[0];

    if (!isDev() || first === undefined) {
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
    <TableFooter v-if="rows.length > 0" :aria-label="regionLabel" data-slot="table-summary">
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
