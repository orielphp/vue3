<script setup lang="ts">
import { computed } from "vue";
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
    /**
     * The wire's `recordActionsAlignment` (ADR-0071 amendment 2). Absent means
     * the table did not move it off the default its POSITION implies, which the
     * server has already resolved, so `leading` remains the fallback and this
     * prop only ever carries a deliberate choice.
     */
    align?: string;
    /**
     * The keys this row hides (ADR-0080 D1), straight off the row's reserved
     * `_hiddenActions`. Absent means nothing is hidden.
     */
    hiddenActions?: string[];
}>();

/**
 * The actions this row actually draws.
 *
 * Matching is by the node's own `key`, never by index or label: an index breaks
 * the moment a group nests children, and a label is translatable and not
 * unique. The server refuses to serialize a per-record action without a unique
 * key, so a key here always names exactly one action.
 *
 * An action with NO key is never hidden, which is not a special case so much as
 * the same rule read from the other side: an unkeyed action is one that asked
 * no per-record question, so no row has anything to say about it.
 */
const visibleActions = computed<RowActionNode[]>(() => {
    const hidden = props.hiddenActions;

    if (hidden === undefined || hidden.length === 0) {
        return props.actions;
    }

    return props.actions.filter((action) => action.key === undefined || !hidden.includes(action.key));
});

/**
 * v5's own arm set, from `index.blade.php:2263` at v5.8.0: `left` folds into
 * `start` and `right` into `end`, and `justify` into `between`.
 *
 * It maps more of the shared `Alignment` vocabulary than a column's alignment
 * does, and that is the enum's own recorded contract rather than drift ("the
 * remaining members ride the wire and degrade ... until a renderer maps them").
 * `between` is meaningless on a table cell's text and useful on a row of
 * buttons, which is why this surface maps it and that one does not.
 */
const ALIGNMENTS: Record<string, string> = {
    start: "justify-start",
    left: "justify-start",
    center: "justify-center",
    end: "justify-end",
    right: "justify-end",
    between: "justify-between",
    justify: "justify-between",
};

const alignClass = computed<string>(() => {
    const declared = props.align === undefined ? undefined : ALIGNMENTS[props.align];

    // An unmapped member degrades to the positional default rather than to no
    // justification at all, so a wire value this renderer has not learned yet
    // still paints where the reader expects it.
    return declared ?? (props.leading === true ? "justify-start" : "justify-end");
});

// An uncolored row action reads as a ghost; an explicit color keeps its surface.
function rowActionClass(action: RowActionNode): string {
    return action.props?.color === undefined ? `${ROW_ACTION_BASE} ${ROW_ACTION_GHOST}` : ROW_ACTION_BASE;
}
</script>

<template>
    <div class="flex gap-2" :class="alignClass">
        <template v-for="(action, index) in visibleActions" :key="index">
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
