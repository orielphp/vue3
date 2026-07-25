<script setup lang="ts">
import OrielAction from "@/components/OrielAction.vue";
import { type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";

/**
 * A cell whose click fires an action (ADR-0033 L2).
 *
 * This is deliberately thin. The dispatch, the pending flag, the hoisted
 * confirmation dialog, and the modal opening are all OrielAction's, unchanged:
 * a cell action IS a row action at finer grain, which is what the parity report
 * predicted it would be. The only two differences live here. The button shows
 * the cell's own content through OrielAction's slot rather than the action's
 * label, and it is styled as a link rather than a button, because a grid of
 * solid buttons in a table column reads as chrome rather than as data.
 *
 * It stays a real <button>. Keyboard focus, Enter and Space activation, the
 * disabled state, and the announced role all come from the platform; a div with
 * a click handler would need every one of them rebuilt and would still be
 * invisible to assistive technology as a control.
 */
const props = defineProps<{
    action: RowActionNode;
    rowKey: string;
}>();

// {key} is substituted per row exactly as it is for a row action (ADR-0012 D4).
const node = () => substituteRowActionKey(props.action, props.rowKey);

// Strip the button surface back to a link affordance while keeping the real
// element. The danger colour still reads through, since the vendored
// destructive treatment is already a soft text colour (ADR-0010).
const CELL_ACTION_CLASS =
    "h-auto w-auto justify-start border-0 bg-transparent p-0 font-normal underline-offset-4 shadow-none hover:bg-transparent hover:underline";
</script>

<template>
    <OrielAction :node="node()" :class="CELL_ACTION_CLASS" data-slot="table-cell-action">
        <slot />
    </OrielAction>
</template>
