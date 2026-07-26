<script setup lang="ts">
import { computed } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import { textColor } from "@/lib/colorVariant";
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
/**
 * dark:bg-transparent is not redundant with bg-transparent. The vendored
 * destructive variant carries `dark:bg-destructive/20`, and a `dark:` variant
 * outranks an unprefixed utility in the cascade, so the plain bg-transparent
 * left a reddish-brown wash behind the text in dark mode: measured 4.47:1
 * against #472928, just under the 4.5 threshold, and caught by the axe gate
 * rather than by eye. Both hover pairs need the same treatment.
 */
const CELL_ACTION_BASE =
    "h-auto w-auto justify-start border-0 bg-transparent dark:bg-transparent p-0 font-normal underline-offset-4 shadow-none hover:bg-transparent dark:hover:bg-transparent hover:underline";

/**
 * Stripping the button surface also strips the pairing its text colour assumed.
 * The vendored destructive variant is `text-destructive-foreground`, a light
 * text meant to sit on a solid red fill; left on a transparent cell it fails
 * contrast outright (caught by the axe gate, not by eye). The on-transparent
 * vocabulary is the same TEXT_CLASS map the display cells already use through
 * textColor(), so a danger cell action reads `text-destructive`, the token the
 * host tunes for contrast in both modes (ADR-0010).
 */
const cellActionClass = computed<string>(
    () => `${CELL_ACTION_BASE} ${textColor(props.action.props?.color as string | undefined, "cell action")}`,
);
</script>

<template>
    <!-- The data-slot rides this wrapper, not OrielAction: OrielAction declares
         inheritAttrs:false so unknown wire attrs never leak onto its button,
         which also means an attribute passed from here would be dropped. The
         span is display:contents so it adds no box to the cell's layout. -->
    <span data-slot="table-cell-action" class="contents">
        <OrielAction :node="node()" :class="cellActionClass">
            <template #content><slot /></template>
        </OrielAction>
    </span>
</template>
