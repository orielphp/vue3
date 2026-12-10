<script setup lang="ts">
import { computed, inject } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import { textColorInheritingPrimary } from "@/lib/colorVariant";
import { orielOuterRowsKey, type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";

/**
 * A cell whose click fires an action. Deliberately thin: dispatch, pending state, the hoisted
 * confirmation and modal opening are OrielAction's, since a cell action is a row action at finer
 * grain. The two differences: the button shows the cell's content through OrielAction's slot, and
 * it is styled as a link, since a column of solid buttons reads as chrome.
 *
 * It stays a real <button>: focus, Enter and Space, the disabled state and the announced role come
 * from the platform.
 */
const props = defineProps<{
    action: RowActionNode;
    rowKey: string;
}>();

// {key} is substituted per row as for a row action, {outer} as for one inside row modals.
const outerRows = inject(orielOuterRowsKey, undefined);
const node = () => substituteRowActionKey(props.action, props.rowKey, undefined, undefined, outerRows?.value);

// The button surface stripped back to a link affordance while keeping the real element; the danger
// colour reads through, since the vendored destructive treatment is already a soft text colour.
/**
 * dark:bg-transparent is not redundant: the vendored destructive variant carries
 * `dark:bg-destructive/20`, and a `dark:` variant outranks an unprefixed utility, so plain
 * bg-transparent left a reddish wash in dark mode at 4.47:1, under the 4.5 threshold. Both hover
 * pairs need the same.
 */
const CELL_ACTION_BASE =
    "h-auto w-auto justify-start border-0 bg-transparent dark:bg-transparent p-0 font-normal underline-offset-4 shadow-none hover:bg-transparent dark:hover:bg-transparent hover:underline";

/**
 * Stripping the surface also strips the pairing its text colour assumed: the vendored destructive
 * variant is `text-destructive-foreground`, light text meant for a solid red fill, which fails
 * contrast on a transparent cell. The on-transparent vocabulary is the TEXT_CLASS map the display
 * cells use through textColor(), so a danger cell action reads `text-destructive`.
 */
// A primary (default) action keeps the cell's own text colour, as v5 draws a column action's content: the default variant's text-primary-foreground is meant for its solid fill.
const cellActionClass = computed<string>(
    () => `${CELL_ACTION_BASE} ${textColorInheritingPrimary(props.action.props?.color as string | undefined, "cell action") || "text-inherit"}`,
);
</script>

<template>
    <!--
      The data-slot rides this wrapper, since OrielAction declares inheritAttrs:false and would
      drop it. display:contents adds no box.
    -->
    <span data-slot="table-cell-action" class="contents">
        <OrielAction :node="node()" :class="cellActionClass">
            <template #content><slot /></template>
        </OrielAction>
    </span>
</template>
