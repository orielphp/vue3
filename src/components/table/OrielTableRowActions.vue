<script setup lang="ts">
import { computed, inject } from "vue";
import { orielOuterRowKey, orielOuterRowsKey, type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import type { OrielNode } from "@/protocol";

/**
 * A row's record actions, without a cell wrapper: the headed table wraps this in a TableCell, and
 * the layout row places it beside the content.
 *
 * Compact base utilities, denser than the default action so several fit on a row. An uncoloured
 * action reads as a quiet ghost: the vendored default variant is solid, so the ghost utilities
 * override it through OrielAction's class passthrough. An explicit colour keeps its surface, and
 * the vendored destructive variant is already soft.
 */
const ROW_ACTION_BASE = "h-7 gap-1 px-2 text-xs";
const ROW_ACTION_GHOST = "bg-transparent text-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted/50";

const props = defineProps<{
    actions: RowActionNode[];
    rowKey: string;
    /**
     * True when the row places its actions ahead of the data. The justification lives on this flex
     * row because `text-align` on the enclosing <td> is inert against a flex container.
     */
    leading?: boolean;
    /**
     * The wire's `recordActionsAlignment`. Absent means the default the position implies, already
     * resolved by the server, so `leading` is the fallback and this carries only a deliberate
     * choice.
     */
    align?: string;
    /** The keys this row hides, off its reserved `_hiddenActions`; absent means none. */
    hiddenActions?: string[];
    /** The urls this row's record resolves, off its reserved `_actionUrls`, by action key. */
    actionUrls?: Record<string, string>;
    /** The props this row's record resolves, off its reserved `_actionProps`, by action key. */
    actionProps?: Record<string, Record<string, unknown>>;
}>();

// The outer row, when this table sits inside another table's row modal.
const outerRow = inject(orielOuterRowKey, undefined);
const outerKey = computed(() => outerRow?.value);
const outerRows = inject(orielOuterRowsKey, undefined);

/**
 * The actions this row draws. Matching is by the node's own `key`, never index or label: an index
 * breaks once a group nests children, and a label is translatable and not unique. The server
 * refuses to serialize a per-record action without a unique key, at any depth of a group. An
 * unkeyed action is never hidden: it asked no per-record question.
 */
function withoutHidden(actions: RowActionNode[], hidden: string[]): RowActionNode[] {
    return actions
        .filter((action) => action.key === undefined || !hidden.includes(action.key))
        .map((action) => (action.children === undefined ? action : { ...action, children: withoutHidden(action.children, hidden) }));
}

const visibleActions = computed<RowActionNode[]>(() => {
    const hidden = props.hiddenActions;

    if (hidden === undefined || hidden.length === 0) {
        return props.actions;
    }

    return withoutHidden(props.actions, hidden);
});

/**
 * As in v5, `left` folds into `start`, `right` into `end`, `justify` into `between`. It maps
 * more of `Alignment` than a column does, as the enum's contract allows: `between` is
 * meaningless on a cell's text and useful on a row of buttons.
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

    // An unmapped member degrades to the positional default rather than no justification, so an
    // unfamiliar wire value still paints where expected.
    return declared ?? (props.leading === true ? "justify-start" : "justify-end");
});

// The square only for an icon-only trigger (OrielActionGroup's own test), so a label keeps
// its width.
function rowGroupClass(group: RowActionNode): string {
    const iconOnly = group.props?.label === undefined || group.props?.variant === "iconButton";

    return `${ROW_ACTION_BASE} ${ROW_ACTION_GHOST}${iconOnly ? " size-7 px-0" : ""}`;
}

function rowActionClass(action: RowActionNode): string {
    return action.props?.color === undefined ? `${ROW_ACTION_BASE} ${ROW_ACTION_GHOST}` : ROW_ACTION_BASE;
}

// A button group's children are the row's own actions, so they take the same classes.
function rowItemClass(child: OrielNode): string {
    const node = child as RowActionNode;

    return node.type === "action-group" ? rowGroupClass(node) : rowActionClass(node);
}
</script>

<template>
    <div class="flex gap-2" :class="alignClass">
        <template v-for="(action, index) in visibleActions" :key="index">
            <OrielActionGroup
                v-if="action.type === 'action-group'"
                :node="substituteRowActionKey(action, props.rowKey, outerKey, props.actionUrls, props.actionProps, outerRows)"
                :class="rowGroupClass(action)"
                :item-class="rowItemClass"
            />
            <OrielAction
                v-else
                :node="substituteRowActionKey(action, props.rowKey, outerKey, props.actionUrls, props.actionProps, outerRows)"
                :class="rowActionClass(action)"
            />
        </template>
    </div>
</template>
