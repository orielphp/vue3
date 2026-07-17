<script setup lang="ts">
import { TableCell } from "@/components/ui/table";
import { type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";

// Compact base utilities for a row action button, denser than the default
// action so several fit on a row. An uncolored action also reads as a quiet
// ghost surface (ADR-0012 amendment A3): the vendored default variant is solid,
// so the ghost utilities override it through OrielAction's class passthrough,
// with no size or variant author API. An explicit color keeps its own surface,
// and the vendored destructive variant is already a soft destructive, so a
// danger row action stays soft without extra work.
const ROW_ACTION_BASE = "h-7 gap-1 px-2 text-xs";
const ROW_ACTION_GHOST = "bg-transparent text-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted/50";

// The record actions carried on the wire and the key of the row they belong to;
// the key is substituted into each action before it renders (ADR-0012 D4).
const props = defineProps<{
    actions: RowActionNode[];
    rowKey: string;
}>();

// An uncolored row action reads as a ghost; an explicit color keeps its surface.
function rowActionClass(action: RowActionNode): string {
    return action.props?.color === undefined ? `${ROW_ACTION_BASE} ${ROW_ACTION_GHOST}` : ROW_ACTION_BASE;
}
</script>

<template>
    <TableCell data-slot="table-row-actions" class="text-right">
        <div class="flex justify-end gap-2">
            <template v-for="(action, index) in props.actions" :key="index">
                <OrielActionGroup
                    v-if="action.type === 'action-group'"
                    :node="substituteRowActionKey(action, props.rowKey)"
                    :class="`${ROW_ACTION_BASE} ${ROW_ACTION_GHOST} size-7 px-0`"
                />
                <OrielAction
                    v-else
                    :node="substituteRowActionKey(action, props.rowKey)"
                    :class="rowActionClass(action)"
                />
            </template>
        </div>
    </TableCell>
</template>
