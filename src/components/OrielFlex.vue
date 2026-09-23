<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import OrielWithheldContent from "@/components/region/OrielWithheldContent.vue";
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
    /**
     * ADR-0082: keep the row in view while the page scrolls past it. Absent
     * unless asked, which is every Flex shipped before that record.
     */
    sticky?: boolean;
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
//
// ADR-0082 PAID THAT PRICE AGAIN, twice in one change. A STICKY row is two
// nested elements rather than one: the outer holds the row's place in the flow
// so the page does not jump by its height the moment it lifts, and it is what
// the observers watch; the inner one is the row, which leaves the flow when
// pinned. The first attempt made the sentinel a SIBLING of the row, and the
// second put an explanatory comment above the root here. Both make the
// component multi-root, and the same assertion caught both.
/**
 * A sticky row (ADR-0082) is PINNED while its own place is off screen and
 * released once that place scrolls into view.
 *
 * WHY THERE IS A SENTINEL AND TWO OBSERVERS HERE. `position: sticky` was tried
 * first and measured: a sticky element sticks within its PARENT's box, and a
 * row in a flex-column page whose children each size to their own content has
 * no range to stick through, so it scrolled clean away (painted top -671 after
 * an 800px scroll). `position: fixed` pins reliably and leaves the flow, which
 * is why it needs the other two pieces: a zero-height SENTINEL holding the
 * row's place so the page does not jump when it lifts, and the sentinel's
 * width copied onto the pinned row so it does not span the whole viewport. v5
 * reaches the same three pieces through Alpine's x-intersect and a
 * ResizeObserver; this is the same shape without the directive.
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

    // The height is measured while the row is still IN the flow, because once
    // it lifts the element holding its place has none of its own to report.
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

    // Released once the row's own place is in view, which is v5's
    // `x-intersect:enter.half` in the observer's own vocabulary: a threshold of
    // 1 on a zero-height sentinel fires when it is fully on screen.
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

const container = computed(() => flexClasses(props.from, props.align, props.verticalAlignment, props.sticky === true && pinned.value));

// The pinned row is out of flow, so its width and its left edge come from the
// sentinel that kept its place rather than from the viewport.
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
        <div data-slot="flex" :class="container" :style="pinnedStyle">
            <OrielWithheldContent v-if="props.node.props?.withheld !== undefined" :node="props.node" />
            <template v-else>
                <template v-for="item in items" :key="item.node.key">
                    <div v-if="item.wrapped" :class="item.classes.length > 0 ? item.classes : undefined">
                        <OrielNodeRenderer :node="item.node" />
                    </div>
                    <OrielNodeRenderer v-else :node="item.node" />
                </template>
            </template>
        </div>
    </div>

    <div v-else data-slot="flex" :class="container">
        <OrielWithheldContent v-if="props.node.props?.withheld !== undefined" :node="props.node" />
        <template v-else>
            <template v-for="item in items" :key="item.node.key">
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
