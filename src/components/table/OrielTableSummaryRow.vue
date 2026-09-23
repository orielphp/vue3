<script setup lang="ts">
import { TableCell, TableRow } from "@/components/ui/table";
import type { TableSummaryEntry, TableSummaryRow } from "@/composables/orielTableState";

// One summary row, shared by the footer (ADR-0034) and the per-group rows the
// body draws where a group ends (ADR-0097 D3), so both line up the same way.

/** The subset of a column definition a summary row reads. */
interface SummaryColumn {
    key: string;
    label?: string;
    align?: string;
}

const props = defineProps<{
    row: TableSummaryRow;
    /** The CURRENT visible order, so hide and reorder move a summary for free. */
    columns: SummaryColumn[];
    hasSelection: boolean;
    hasRecordActions: boolean;
    actionsBeforeCells: boolean;
    actionsBeforeColumns: boolean;
    /**
     * A groupsOnly() report's row (ADR-0098), where the heading IS the row's
     * identity: it becomes the row's own header, as v5's `<th scope="row">`
     * is, and reads as content rather than as a muted label.
     */
    headingIsRowHeader?: boolean;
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
function headingSpan(): number {
    let span = 0;

    for (const column of props.columns) {
        if (props.row.values[column.key] !== undefined) {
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
function tailColumns(): SummaryColumn[] {
    return props.columns.slice(headingSpan());
}

/**
 * Whether the heading cell also has to carry a value. Only reachable when the
 * first VISIBLE column carries a summary, which the construction guard forbids
 * in the declared order and only a hide or a reorder can produce. Dropping the
 * author's value to protect a layout rule would be the wrong trade, so the cell
 * carries both: heading above, value below.
 */
function sharedEntries(): TableSummaryEntry[] {
    const first = props.columns[0];

    return first === undefined || props.row.values[first.key] === undefined ? [] : entriesFor(first.key);
}

/** Normalises the ADR-0024 scalar-or-list cell into a list for rendering. */
function entriesFor(key: string): TableSummaryEntry[] {
    const value = props.row.values[key];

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
</script>

<template>
    <TableRow>
        <!-- The selection and row-action cells mirror the body's, so the row's
             cell count matches a body row's and the columns line up. Empty
             rather than absent: a missing cell would shift every summary one
             column to the left. -->
        <TableCell v-if="actionsBeforeCells" class="w-0" />
        <TableCell v-if="hasSelection" class="w-10" />
        <TableCell v-if="actionsBeforeColumns" class="w-0" />
        <th
            v-if="headingIsRowHeader"
            scope="row"
            :colspan="headingSpan()"
            class="p-2 text-left align-middle font-medium whitespace-nowrap"
            data-slot="table-cell"
            data-oriel-summary-heading
        >
            {{ row.heading }}
            <div v-for="entry in sharedEntries()" :key="entry.label ?? entry.value">
                <span v-if="entry.label" class="text-muted-foreground mr-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
            </div>
        </th>
        <TableCell
            v-else
            :colspan="headingSpan()"
            class="text-muted-foreground font-normal"
            data-oriel-summary-heading
        >
            {{ row.heading }}
            <div v-for="entry in sharedEntries()" :key="entry.label ?? entry.value" class="text-foreground font-medium">
                <span v-if="entry.label" class="text-muted-foreground mr-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
            </div>
        </TableCell>
        <TableCell
            v-for="column in tailColumns()"
            :key="column.key"
            :class="alignClass(column)"
            data-oriel-summary-cell
            :data-oriel-summary-key="column.key"
        >
            <div v-for="entry in entriesFor(column.key)" :key="entry.label ?? entry.value">
                <span v-if="entry.label" class="text-muted-foreground mr-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
            </div>
        </TableCell>
        <TableCell v-if="hasRecordActions && !actionsBeforeCells && !actionsBeforeColumns" />
    </TableRow>
</template>
