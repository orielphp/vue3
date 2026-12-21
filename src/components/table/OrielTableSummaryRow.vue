<script setup lang="ts">
import { TableCell, TableRow } from "@/components/ui/table";
import { useStacked } from "@/composables/orielStacked";
import type { TableSummaryEntry, TableSummaryRow } from "@/composables/orielTableState";

// One summary row, shared by the footer and the per-group rows where a group ends, so both line up
// the same way.

interface SummaryColumn {
    key: string;
    label?: string;
    align?: string;
}

// Stacked, a summary row is a block: the heading, then each summarized column under its own label,
// since the cells no longer sit under the columns they total.
const stacked = useStacked();

const props = defineProps<{
    row: TableSummaryRow;
    /** The current visible order, so hiding and reordering move a summary for free. */
    columns: SummaryColumn[];
    hasSelection: boolean;
    hasRecordActions: boolean;
    actionsBeforeCells: boolean;
    actionsBeforeColumns: boolean;
    /**
     * A groupsOnly() report's row, where the heading is the row's identity: it becomes the row's
     * own header, as v5's `<th scope="row">` is, reading as content rather than a muted label.
     */
    headingIsRowHeader?: boolean;
}>();

/**
 * The heading cell's colspan, v5's geometry: the heading owns the leading run of columns carrying
 * no summary value, so a table summarized only on its last column reads "Total ...... 143,900"
 * rather than leaving empty cells between label and number. Resolved here because it depends on
 * the current visible order, which the reader can change without the server knowing. At least 1: a
 * summarized first column still needs its own cell.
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
 * The columns that render their own summary cell: everything after the heading's span. One with no
 * value renders an empty cell, which is what absence on the wire means; stacked, it is drawn hidden,
 * so each value keeps the header of its own column.
 */
function tailColumns(): SummaryColumn[] {
    return props.columns.slice(headingSpan());
}

/**
 * Whether the heading cell also carries a value: only when the first visible column carries a
 * summary, which the construction guard forbids in declared order and only a hide or reorder can
 * produce. Dropping the author's value to protect a layout rule would be the wrong trade, so the
 * cell carries both.
 */
function sharedEntries(): TableSummaryEntry[] {
    const first = props.columns[0];

    return first === undefined || props.row.values[first.key] === undefined ? [] : entriesFor(first.key);
}

function entriesFor(key: string): TableSummaryEntry[] {
    const value = props.row.values[key];

    if (value === undefined) {
        return [];
    }

    return typeof value === "string" ? [{ value }] : value;
}

/**
 * Whether any column drawn at this width carries a value for the row. A stacked row is a
 * block of its own, so one left with only a heading would be a line of nothing; it draws
 * nothing instead, while a table row keeps its heading over the empty cells.
 */
function hasDrawnValue(): boolean {
    return props.columns.some((column) => props.row.values[column.key] !== undefined);
}

function alignClass(column: SummaryColumn): string[] {
    if (column.align === "center") {
        return ["text-center"];
    }

    return column.align === "end" ? ["text-end"] : [];
}
</script>

<template>
    <!-- Not interactive, so no hover tint: on the footer's muted background it fails contrast. -->
    <TableRow v-if="!stacked || hasDrawnValue()" class="hover:bg-transparent" :class="stacked ? 'block px-4 py-2' : undefined">
        <!--
          The selection and row-action cells mirror the body's so the columns line up. Empty
          rather than absent: a missing cell would shift every summary one column left, under the
          stacked table's hidden header row too, where they are drawn hidden.
        -->
        <TableCell v-if="actionsBeforeCells" :class="stacked ? 'sr-only' : 'w-0'" />
        <TableCell v-if="hasSelection" :class="stacked ? 'sr-only' : 'w-10'" />
        <TableCell v-if="actionsBeforeColumns" :class="stacked ? 'sr-only' : 'w-0'" />
        <th
            v-if="headingIsRowHeader"
            scope="row"
            :colspan="headingSpan()"
            class="p-2 text-start align-middle font-medium whitespace-nowrap"
            :class="stacked ? 'block px-0' : undefined"
            data-slot="table-cell"
            data-oriel-summary-heading
        >
            {{ row.heading }}
            <div v-for="entry in sharedEntries()" :key="entry.label ?? entry.value" v-bind="entry.extraAttributes">
                <span v-if="entry.label" class="text-muted-foreground me-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
            </div>
        </th>
        <TableCell
            v-else
            :colspan="headingSpan()"
            class="text-muted-foreground font-normal"
            :class="stacked ? 'block px-0' : undefined"
            data-oriel-summary-heading
        >
            {{ row.heading }}
            <div v-for="entry in sharedEntries()" :key="entry.label ?? entry.value" class="text-foreground font-medium" v-bind="entry.extraAttributes">
                <span v-if="entry.label" class="text-muted-foreground me-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
            </div>
        </TableCell>
        <TableCell
            v-for="column in tailColumns()"
            :key="column.key"
            :class="stacked ? (entriesFor(column.key).length > 0 ? 'block px-0 py-1' : 'sr-only') : alignClass(column)"
            data-oriel-summary-cell
            :data-oriel-summary-key="column.key"
        >
            <div v-if="stacked && entriesFor(column.key).length > 0" class="text-sm font-semibold text-muted-foreground" data-slot="table-cell-label">
                {{ column.label ?? column.key }}
            </div>
            <div v-for="entry in entriesFor(column.key)" :key="entry.label ?? entry.value" v-bind="entry.extraAttributes">
                <span v-if="entry.label" class="text-muted-foreground me-1 font-normal">{{ entry.label }}</span>{{ entry.value }}
            </div>
        </TableCell>
        <TableCell v-if="hasRecordActions && !actionsBeforeCells && !actionsBeforeColumns" :class="stacked ? 'sr-only' : undefined" />
    </TableRow>
</template>
