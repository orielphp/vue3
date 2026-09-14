<script setup lang="ts">
import { computed } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { flexClasses, flexItemClasses, rendersNoBox } from "@/lib/gridClasses";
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
        // A child that renders no box (a hidden field, ADR-0049) takes no item
        // wrapper: the wrapper would be the flex item, so it would take a slot
        // and add a gap around nothing.
        wrapped: !rendersNoBox(child.type),
        classes: flexItemClasses(child.props?.grow, child.props?.columnOrder),
    })),
);

// The root carries `data-slot="flex"`, this repo's stable hook for a node's own
// root element, and Flex was the one layout node without it. A geometry test
// therefore had to reach the row as `.flex`, which names a CLASS rather than a
// node: it matches the first flex-classed element in the subtree, so any field
// rendering `class="flex"` above the row silently becomes the thing under test.
// Not hypothetical — an application-owned field placed ahead of a Flex row
// (ADR-0079) turned a passing reflow assertion red while the row was correct.
//
// It lives here rather than above the element because a comment beside the root
// in the template makes the component multi-root, which changes what
// `wrapper.element.children` returns and breaks the Hidden-takes-no-flex-slot
// assertion in `tests/datetime-color-hidden.test.ts`.
const container = computed(() => flexClasses(props.from, props.align, props.verticalAlignment));
</script>

<template>
    <div data-slot="flex" :class="container">
        <template v-for="item in items" :key="item.node.key">
            <div
                v-if="item.wrapped"
                :class="item.classes.length > 0 ? item.classes : undefined"
            >
                <OrielNodeRenderer :node="item.node" />
            </div>
            <OrielNodeRenderer v-else :node="item.node" />
        </template>
    </div>
</template>
