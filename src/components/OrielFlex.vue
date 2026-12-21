<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import OrielWithheldContent from "@/components/region/OrielWithheldContent.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { childKeys } from "@/lib/childKeys";
import { flexClasses, flexItemClasses, rendersNoBox } from "@/lib/gridClasses";
import type { OrielNode } from "@/protocol";

// The row renders its own subtree: growth belongs to the flex item's wrapper, and only the raw
// node knows whether its child opted out.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the row. */
    extraAttributes?: Record<string, unknown>;
    from?: string;
    align?: string;
    verticalAlignment?: string;
    /** Keeps the row in view while the page scrolls past it. Absent unless asked. */
    sticky?: boolean;
    /** Core's actions row, which wraps its buttons where they do not fit. */
    wrap?: boolean;
    node: OrielNode;
}>();

// columnSpan and columnStart are not read: a flex child is not a grid item, so they would be
// inert. columnOrder is read, since CSS order applies to flex items.
const items = computed(() => {
    const children = props.node.children ?? [];
    const keys = childKeys(children);

    return children.map((child, index) => ({
        node: child,
        key: keys[index],
        // A child that renders no box (a hidden field) takes no item wrapper, which would take a
        // slot and add a gap around nothing.
        wrapped: !rendersNoBox(child.type),
        classes: flexItemClasses(child.props?.grow, child.props?.columnOrder),
    }));
});

// The root carries `data-slot="flex"`, the stable hook for a node's own root: a `.flex`
// selector names a class, and would match any field rendering `class="flex"` above the row.
//
// This note lives here rather than beside the root because a template comment there makes the
// component multi-root, which changes `wrapper.element.children`. A sticky row is two nested
// elements for the same reason: the outer holds the row's place in the flow and is what the
// observers watch, the inner is the row, which leaves the flow when pinned. A sibling sentinel
// would also make the component multi-root.
/**
 * A sticky row is pinned while its own place is off screen and released once that place scrolls
 * into view.
 *
 * `position: sticky` does not work here: a sticky element sticks within its parent's box, and a
 * row in a flex-column page whose children size to their content has no range to stick through.
 * `position: fixed` pins reliably but leaves the flow, hence a zero-height sentinel holding the
 * row's place so the page does not jump, and the sentinel's width copied onto the pinned row so it
 * does not span the viewport. v5 builds the same three pieces with Alpine's x-intersect and a
 * ResizeObserver.
 */
const sentinel = ref<HTMLElement | null>(null);
const pinned = ref(false);
const pinnedBox = ref<{ left: number; width: number } | null>(null);
const pinnedHeight = ref<number | null>(null);

function measure(): void {
    const element = sentinel.value;

    if (element === null) {
        return;
    }

    const box = element.getBoundingClientRect();
    pinnedBox.value = { left: Math.round(box.left), width: Math.round(box.width) };

    // The height is measured while the row is still in the flow: once it lifts, the element
    // holding its place has none of its own.
    const row = element.firstElementChild;

    if (!pinned.value && row !== null) {
        pinnedHeight.value = Math.round(row.getBoundingClientRect().height);
    }
}

let visibility: IntersectionObserver | undefined;
let resize: ResizeObserver | undefined;

onMounted(() => {
    if (props.sticky !== true || sentinel.value === null || typeof IntersectionObserver === "undefined") {
        return;
    }

    measure();

    // Released once the row's place is in view, v5's `x-intersect:enter.half`: a threshold of 1 on
    // a zero-height sentinel fires when it is fully on screen.
    visibility = new IntersectionObserver(
        (entries) => {
            const entry = entries[0];

            if (entry !== undefined) {
                pinned.value = !entry.isIntersecting;
            }
        },
        { threshold: 1 },
    );

    visibility.observe(sentinel.value);

    if (typeof ResizeObserver !== "undefined") {
        resize = new ResizeObserver(measure);
        resize.observe(sentinel.value);
    }
});

onBeforeUnmount(() => {
    visibility?.disconnect();
    resize?.disconnect();
});

const container = computed(() => flexClasses(props.from, props.align, props.verticalAlignment, props.sticky === true && pinned.value, props.wrap));

// The pinned row is out of flow, so its width and left edge come from the sentinel holding its
// place.
const pinnedStyle = computed(() =>
    props.sticky === true && pinned.value && pinnedBox.value !== null
        ? { left: `${pinnedBox.value.left}px`, width: `${pinnedBox.value.width}px` }
        : undefined,
);
</script>

<template>
    <div
        v-if="props.sticky === true"
        ref="sentinel"
        data-slot="flex-sentinel"
        :style="pinned && pinnedHeight !== null ? { minHeight: `${pinnedHeight}px` } : undefined"
    >
        <div data-slot="flex" :class="container" :style="pinnedStyle" v-bind="extraAttributes">
            <OrielWithheldContent v-if="props.node.props?.withheld !== undefined" :node="props.node" />
            <template v-else>
                <template v-for="item in items" :key="item.key">
                    <div v-if="item.wrapped" :class="item.classes.length > 0 ? item.classes : undefined">
                        <OrielNodeRenderer :node="item.node" />
                    </div>
                    <OrielNodeRenderer v-else :node="item.node" />
                </template>
            </template>
        </div>
    </div>

    <div v-else data-slot="flex" :class="container" v-bind="extraAttributes">
        <OrielWithheldContent v-if="props.node.props?.withheld !== undefined" :node="props.node" />
        <template v-else>
            <template v-for="item in items" :key="item.key">
                <div
                    v-if="item.wrapped"
                    :class="item.classes.length > 0 ? item.classes : undefined"
                >
                    <OrielNodeRenderer :node="item.node" />
                </div>
                <OrielNodeRenderer v-else :node="item.node" />
            </template>
        </template>
    </div>
</template>
