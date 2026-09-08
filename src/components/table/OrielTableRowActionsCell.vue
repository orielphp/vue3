<script setup lang="ts">
import { TableCell } from "@/components/ui/table";
import type { RowActionNode } from "@/lib/rowActions";
import OrielTableRowActions from "@/components/table/OrielTableRowActions.vue";

// The headed table's actions cell: the shared button row (OrielTableRowActions)
// inside a <td>. Columns-layout mode mounts the same buttons with no cell,
// because that mode has no table element at all (ADR-0034 L1).
//
// ALIGNMENT FOLLOWS THE POSITION (ADR-0071's amendment), and this was found by
// measuring rather than by reading. A table cell with no width of its own takes
// its share of the leftover track, so a LEADING actions cell measured 355px wide
// on the playground's labels table: right-aligned inside it, the buttons sat
// hard against the first data column with a wide gap behind them, reading as
// though they belonged to the value on their right rather than to the row.
//
// The alignment alone was not enough, and the second half was found on the
// screenshot rather than in the numbers. A `<table>` shares its leftover track
// across cells that declare no width, so a leading actions cell grew to 355px
// and left a ~220px HOLE between the buttons and the first data column, reading
// as a floating column of its own. Trailing, the same slack is invisible: it
// sits BEFORE right-aligned buttons that end at the table's edge and looks like
// padding. So a leading cell shrinks to its content (`w-0 whitespace-nowrap`)
// and the freed width goes to the data.
//
// Scoped to the leading case deliberately. Shrinking a trailing cell too would
// arguably be better everywhere, but it would repaint every table in every
// consumer that has row actions, which is not this member's to decide.
//
// v5's markup is position-identical and its alignment comes from a separate
// `recordActionsAlignment()`, which SHIPPED on 2026-09-08 and is the `align`
// prop below. Its default is still derived per position rather than v5's flat
// End, which is the divergence recorded above; what changed is that an author
// who wants something else can now say so instead of living with the default.
defineProps<{
    actions: RowActionNode[];
    rowKey: string;
    /** True when this cell sits ahead of the data cells rather than after them. */
    leading?: boolean;
    /**
     * The wire's `recordActionsAlignment`, passed straight through. It stays
     * off the <td>: a measured pass proved `text-align` here is inert against
     * the flex row inside, so the justification belongs on that row and only
     * the cell's WIDTH is decided here.
     */
    align?: string;
}>();
</script>

<template>
    <TableCell data-slot="table-row-actions" :class="leading === true ? 'w-0 whitespace-nowrap' : 'text-right'">
        <OrielTableRowActions :actions="actions" :row-key="rowKey" :leading="leading" :align="align" />
    </TableCell>
</template>
