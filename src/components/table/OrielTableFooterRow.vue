<script setup lang="ts">
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { TableCell, TableRow } from "@/components/ui/table";
import { useStacked } from "@/composables/orielStacked";
import type { OrielNode } from "@/protocol";

// The column footer row (ADR-0174): content the author put under a column, one cell per visible
// column in the order the reader sees. Not an aggregate, so it never follows the rows.

interface FooterColumn {
    key: string;
    label?: string;
    align?: string;
    footer?: OrielNode[];
}

defineProps<{
    /** The current visible order, so hiding and reordering move a footer with its column. */
    columns: FooterColumn[];
    hasSelection: boolean;
    hasRecordActions: boolean;
    actionsBeforeCells: boolean;
    actionsBeforeColumns: boolean;
}>();

const stacked = useStacked();

// Nodes stack in a column; the column's alignment places each one on the cell's cross axis, so a
// centred column's content shares its centre with the header text above.
function contentClass(column: FooterColumn): string {
    if (column.align === "center") {
        return "flex flex-col items-center gap-2";
    }

    return column.align === "end" ? "flex flex-col items-end gap-2" : "flex flex-col items-start gap-2";
}

function cellClass(column: FooterColumn): string | undefined {
    if (stacked.value) {
        return column.footer?.length ? "block px-0 py-1" : "sr-only";
    }

    return column.align === "center" ? "text-center" : column.align === "end" ? "text-end" : undefined;
}
</script>

<template>
    <!-- Controls, so no hover tint: it would paint under the buttons' own states. -->
    <TableRow class="hover:bg-transparent" :class="stacked ? 'block px-4 py-2' : undefined" data-oriel-footer-row>
        <!-- Empty rather than absent, as the summary row's are: a missing cell would shift every footer one column left. -->
        <TableCell v-if="actionsBeforeCells" :class="stacked ? 'sr-only' : 'w-0'" />
        <TableCell v-if="hasSelection" :class="stacked ? 'sr-only' : 'w-10'" />
        <TableCell v-if="actionsBeforeColumns" :class="stacked ? 'sr-only' : 'w-0'" />
        <TableCell v-for="column in columns" :key="column.key" :class="cellClass(column)" data-oriel-footer-cell :data-oriel-footer-key="column.key">
            <div v-if="stacked && column.footer?.length" class="text-sm font-semibold text-muted-foreground" data-slot="table-cell-label">
                {{ column.label ?? column.key }}
            </div>
            <div v-if="column.footer?.length" :class="contentClass(column)">
                <OrielNodeRenderer v-for="(node, index) in column.footer" :key="index" :node="node" />
            </div>
        </TableCell>
        <TableCell v-if="hasRecordActions && !actionsBeforeCells && !actionsBeforeColumns" :class="stacked ? 'sr-only' : undefined" />
    </TableRow>
</template>
