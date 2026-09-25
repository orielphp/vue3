<script setup lang="ts">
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
    size?: string;
    columns?: number | Record<string, unknown>;
    node: OrielNode;
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);

/**
 * Spelled out per breakpoint and count, since the host scans the built `dist` and a composed name
 * is never generated. Four columns is where v5's examples stop.
 */
const COLUMN_CLASS: Record<string, Record<number, string>> = {
    default: { 1: "columns-1", 2: "columns-2", 3: "columns-3", 4: "columns-4" },
    sm: { 1: "sm:columns-1", 2: "sm:columns-2", 3: "sm:columns-3", 4: "sm:columns-4" },
    md: { 1: "md:columns-1", 2: "md:columns-2", 3: "md:columns-3", 4: "md:columns-4" },
    lg: { 1: "lg:columns-1", 2: "lg:columns-2", 3: "lg:columns-3", 4: "lg:columns-4" },
    xl: { 1: "xl:columns-1", 2: "xl:columns-2", 3: "xl:columns-3", 4: "xl:columns-4" },
};

const columnClasses = computed<string[]>(() => {
    // v5's default for this component.
    const declared = props.columns ?? { sm: 2 };
    const perBreakpoint = typeof declared === "number" ? { default: declared } : declared;

    return Object.entries(perBreakpoint)
        .map(([breakpoint, count]) => COLUMN_CLASS[breakpoint]?.[Number(count)] ?? "")
        .filter(Boolean);
});

const listClass = computed(() =>
    cn("list-disc ps-5 marker:text-muted-foreground gap-x-6 [&>li]:mb-1", sizeClass(props.size), ...columnClasses.value),
);
</script>

<template>
    <ul :class="listClass" data-oriel-unordered-list>
        <li v-for="child in children" :key="child.key">
            <OrielNodeRenderer :node="child" />
        </li>
    </ul>
</template>
