<script setup lang="ts">
import { computed } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { flexClasses, flexItemClasses } from "@/lib/gridClasses";
import type { OrielNode } from "@/protocol";

// Like the grid containers, the row renders its own subtree: growth belongs to
// the flex item's wrapper and only the raw wire node knows whether its child
// opted out.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    from?: string;
    align?: string;
    verticalAlignment?: string;
    node: OrielNode;
}>();

// columnSpan and columnStart are deliberately not read here: a flex child is not
// a grid item, so those classes would be inert (ADR-0028 L2). columnOrder is
// read, because the CSS order property applies to flex items too.
const items = computed(() =>
    (props.node.children ?? []).map((child) => ({
        node: child,
        classes: flexItemClasses(child.props?.grow, child.props?.columnOrder),
    })),
);

const container = computed(() => flexClasses(props.from, props.align, props.verticalAlignment));
</script>

<template>
    <div :class="container">
        <div
            v-for="item in items"
            :key="item.node.key"
            :class="item.classes.length > 0 ? item.classes : undefined"
        >
            <OrielNodeRenderer :node="item.node" />
        </div>
    </div>
</template>
