<script setup lang="ts">
import { TableCell } from "@/components/ui/table";
import type { RowActionNode } from "@/lib/rowActions";
import OrielTableRowActions from "@/components/table/OrielTableRowActions.vue";

// The headed table's actions cell: the shared button row (OrielTableRowActions)
// inside a <td>. Columns-layout mode mounts the same buttons with no cell,
// because that mode has no table element at all (ADR-0034 L1).
defineProps<{
    actions: RowActionNode[];
    rowKey: string;
}>();
</script>

<template>
    <TableCell data-slot="table-row-actions" class="text-right">
        <OrielTableRowActions :actions="actions" :row-key="rowKey" />
    </TableCell>
</template>
