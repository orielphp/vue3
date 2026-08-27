<script setup lang="ts">
import { computed, watchEffect } from "vue";
import { TableCell, TableFooter, TableRow } from "@/components/ui/table";
import { isDev } from "@/protocol";
import type { TableTr } from "@/lib/tableTranslations";

/** One summarizer's rendered output inside a cell (ADR-0034 S4a). */
interface SummaryEntry {
    label?: string;
    value: string;
}

/** One footer row: its heading and the values keyed by column (ADR-0034 S4a). */
export interface TableSummaryRow {
    heading: string;
    values: Record<string, string | SummaryEntry[]>;
}

/** The subset of a column definition the footer reads. */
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
 * The heading cell's colspan (ADR-0034 S4b, the verified v5 geometry): the
 * heading owns the leading run of columns that carry no summary value, so a
 * three-column table summarized only on its last column reads
 * "Total ...................... 143,900" rather than leaving two empty cells
 * between the label and the number.
 *
 * Resolved here rather than on the server because it depends on the CURRENT
 * visible order. The server's construction guard (S4b) can only see the declared
 * order, and the ADR-0025 manager lets a reader hide columns or drag a
 * summarized column into first position without the server ever learning.
 *
 * At least 1: a summarized first column still needs its own cell to sit in.
 */
function headingSpan(row: TableSummaryRow): number {
    let span = 0;

    for (const column of props.columns) {
        if (row.values[column.key] !== undefined) {
            break;
        }

        span++;
    }

    return Math.max(1, span);
}

/**
 * The columns that render their own summary cell: everything after the heading's
 * span. A column in that tail with no value renders an empty cell, which is what
 * absence on the wire means (ADR-0002 minimisation).
 */
function tailColumns(row: TableSummaryRow): SummaryColumn[] {
    return props.columns.slice(headingSpan(row));
}

/**
 * Whether the heading cell also has to carry a value. Only reachable when the
 * first VISIBLE column carries a summary, which the construction guard forbids
 * in the declared order and only a hide or a reorder can produce. Dropping the
 * author's value to protect a layout rule would be the wrong trade, so the cell
 * carries both: heading above, value below.
 */
function sharedEntries(row: TableSummaryRow): SummaryEntry[] {
    const first = props.columns[0];

    return first === undefined || row.values[first.key] === undefined ? [] : entriesFor(row, first.key);
}

/**
 * The dev warning for that state, raised from an effect rather than from
 * sharedEntries(). Warning inside a function the template calls would fire once
 * per row per render pass, so a two-row footer would spam the console on every
 * reactive update; this fires once per change of the condition.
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

/** Normalises the ADR-0024 scalar-or-list cell into a list for rendering. */
function entriesFor(row: TableSummaryRow, key: string): SummaryEntry[] {
    const value = row.values[key];

    if (value === undefined) {
        return [];
    }

    return typeof value === "string" ? [{ value }] : value;
}

function alignClass(column: SummaryColumn): string[] {
    if (column.align === "center") {
        return ["text-center"];
    }

    return column.align === "end" ? ["text-right"] : [];
}

const regionLabel = computed(() => props.tr("summary", "Summary"));
</script>

<template>
    <TableFooter v-if="rows.length > 0" :aria-label="regionLabel" data-slot="table-summary">
        <TableRow v-for="row in rows" :key="row.heading" :data-oriel-summary-row="row.heading">
            <!-- The selection and row-action cells mirror the body's, so the
                 footer's cell count matches a body row's and the columns line
                 up. Empty rather than absent: a missing cell would shift every
                 summary one column to the left. -->
            <TableCell v-if="actionsBeforeCells" class="w-0" />
            <TableCell v-if="hasSelection" class="w-10" />
            <TableCell v-if="actionsBeforeColumns" class="w-0" />
            <TableCell
                :colspan="headingSpan(row)"
                class="text-muted-foreground font-normal"
                data-oriel-summary-heading
            >
                {{ row.heading }}
                <div v-for="entry in sharedEntries(row)" :key="entry.label ?? entry.value" class="text-foreground font-medium">
                    <span v-if="entry.label" class="text-muted-foreground mr-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
                </div>
            </TableCell>
            <TableCell
                v-for="column in tailColumns(row)"
                :key="column.key"
                :class="alignClass(column)"
                data-oriel-summary-cell
                :data-oriel-summary-key="column.key"
            >
                <div v-for="entry in entriesFor(row, column.key)" :key="entry.label ?? entry.value">
                    <span v-if="entry.label" class="text-muted-foreground mr-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
                </div>
            </TableCell>
            <TableCell v-if="hasRecordActions && !actionsBeforeCells && !actionsBeforeColumns" />
        </TableRow>
    </TableFooter>
</template>
