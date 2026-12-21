<script setup lang="ts">
import { type Breakpoint, CSS_COLUMNS } from "@/lib/gridClassTables";
import { computed } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { sizeClass } from "@/lib/displayTuners";
import { cn } from "@/lib/utils";
import type { OrielNode } from "@/protocol";

// The list renders its own children so each lands in its own <li>.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

/**
 * A bulleted list of components. The list semantics are the point: a screen reader announces how
 * many items there are and which one it is on.
 *
 * CSS multi-column rather than a grid, v5's mechanism (`columns(['sm' => 2])` rendered with
 * `GridDirection::Column`). That gives column-major flow without knowing the row count, which a
 * `grid-flow-col` would need and could not compose into a class the host's scan would generate.
 */
const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the list. */
    extraAttributes?: Record<string, unknown>;
    size?: string;
    columns?: number | Record<string, unknown>;
    node: OrielNode;
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);

const columnClasses = computed<string[]>(() => {
    // v5's default for this component.
    const declared = props.columns ?? { sm: 2 };
    const perBreakpoint = typeof declared === "number" ? { default: declared } : declared;

    return Object.entries(perBreakpoint)
        .map(([breakpoint, count]) => CSS_COLUMNS[breakpoint as Breakpoint]?.[Number(count)] ?? "")
        .filter(Boolean);
});

const listClass = computed(() =>
    cn("list-disc ps-5 marker:text-muted-foreground gap-x-6 [&>li]:mb-1", sizeClass(props.size), ...columnClasses.value),
);
</script>

<template>
    <ul :class="listClass" data-oriel-unordered-list v-bind="extraAttributes">
        <li v-for="child in children" :key="child.key">
            <OrielNodeRenderer :node="child" />
        </li>
    </ul>
</template>
