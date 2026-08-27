<script setup lang="ts">
import { type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";

/**
 * A row's record actions, without any cell wrapper.
 *
 * Extracted from OrielTableRowActionsCell when ADR-0034 L1 added
 * columns-layout mode, which has no <td> to put them in: the headed table wraps
 * this in a TableCell, the layout row places it as a sibling of the content, and
 * the buttons themselves are identical in both.
 *
 * Compact base utilities, denser than the default action so several fit on a
 * row. An uncolored action also reads as a quiet ghost surface (ADR-0012
 * amendment A3): the vendored default variant is solid, so the ghost utilities
 * override it through OrielAction's class passthrough, with no size or variant
 * author API. An explicit color keeps its own surface, and the vendored
 * destructive variant is already a soft destructive, so a danger row action
 * stays soft without extra work.
 */
const ROW_ACTION_BASE = "h-7 gap-1 px-2 text-xs";
const ROW_ACTION_GHOST = "bg-transparent text-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted/50";

const props = defineProps<{
    actions: RowActionNode[];
    rowKey: string;
    /**
     * True when the row places its actions AHEAD of the data (ADR-0071's
     * RecordActionsPosition). The justification lives here rather than on the
     * cell because this flex row is what actually decides it: `text-align` on
     * the enclosing <td> is inert against a flex container, which is what a
     * measured pass caught — the cell's class changed and the buttons did not
     * move a pixel.
     */
    leading?: boolean;
}>();

// An uncolored row action reads as a ghost; an explicit color keeps its surface.
function rowActionClass(action: RowActionNode): string {
    return action.props?.color === undefined ? `${ROW_ACTION_BASE} ${ROW_ACTION_GHOST}` : ROW_ACTION_BASE;
}
</script>

<template>
    <div class="flex gap-2" :class="leading === true ? 'justify-start' : 'justify-end'">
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
</template>
