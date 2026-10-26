<script setup lang="ts">
import { TableCell } from "@/components/ui/table";
import { useStacked } from "@/composables/orielStacked";
import type { RowActionNode } from "@/lib/rowActions";
import OrielTableRowActions from "@/components/table/OrielTableRowActions.vue";

// The headed table's actions cell: the shared button row (OrielTableRowActions) inside a <td>.
// Columns-layout mode mounts the same buttons with no cell.
//
// A table cell with no width shares the leftover track: a leading actions cell grows wide and
// leaves a hole between its buttons and the first data column, reading as a floating column. So
// with no declared alignment the cell shrinks to its content (`w-0 whitespace-nowrap`), leading or
// trailing, and the freed width goes to the data.
//
// A declared alignment keeps the track, because a shrunk cell has no free space and every
// `justify-*` would paint the same; the alignment is a claim about that track.
//
// No `text-right`: it is inert against the flex row inside. `whitespace-nowrap` stays though
// redundant (the vendored TableCell already carries it), so the behaviour does not depend on a
// vendored class; `w-0` is the one discriminator the tests assert.
//
// This goes past v5, which gives its actions cell `whitespace-nowrap` and no width at any position
// while giving `w-1` to every other shrink cell (reorder handle, checkbox, selection). The default
// alignment is derived per position rather than v5's flat end.
const stacked = useStacked();

defineProps<{
    actions: RowActionNode[];
    rowKey: string;
    /** True when this cell sits ahead of the data cells. */
    leading?: boolean;
    /**
     * The wire's `recordActionsAlignment`, passed through, and also the cell's width gate. It is
     * not applied as a text-align (inert against the flex row inside); what is decided here is
     * whether there is a track to justify within, which is why the width reads this prop rather
     * than `leading`.
     */
    align?: string;
    /** The row's reserved `_hiddenActions`, passed through. */
    hiddenActions?: string[];
    /** The row's reserved `_actionUrls`, passed through. */
    actionUrls?: Record<string, string>;
}>();
</script>

<template>
    <TableCell
        data-slot="table-row-actions"
        :class="stacked ? 'block px-4 py-2' : align === undefined ? 'w-0 whitespace-nowrap' : undefined"
    >
        <OrielTableRowActions :actions="actions" :row-key="rowKey" :leading="leading" :align="align" :hidden-actions="hiddenActions" :action-urls="actionUrls" />
    </TableCell>
</template>
