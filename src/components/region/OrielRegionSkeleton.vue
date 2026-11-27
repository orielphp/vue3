<script setup lang="ts">
import { computed } from "vue";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * What a deferred region's space looks like while its content is in flight.
 *
 * The accessible layer is the feature. The bars are `aria-hidden`: a shimmer tells a sighted
 * reader something is coming and tells anyone else nothing. The announced text is all this says,
 * which is why it is server-resolved chrome. v5's placeholder carries `role="status"`,
 * `aria-busy="true"` and an sr-only label, and this ports that.
 *
 * A wrapper element is allowed here: a region must not add a box to its settled layout, and this
 * element exists only while the content is missing.
 */
const props = defineProps<{
    /** A CSS length for the whole placeholder, or undefined to size from the bars. */
    height?: string;
    lines?: number;
    /**
     * A lazy widget's kind, so the placeholder draws that widget's own card and nothing below
     * moves when it fills: `stat` (with `lines` 3 when it has a description), `chart`, or `card`
     * for any other widget at v5's 8rem.
     */
    shape?: "stat" | "chart" | "card";
    /** A stat's sparkline, which the stat draws below its lines. */
    chart?: boolean;
    /** The announced busy text, server-resolved. */
    label: string;
}>();

// A hint about shape, never a promise about what lands, as OrielTable's row skeleton is. Two bars
// at least, so the block reads as content rather than a stray rule.
const bars = computed<number>(() => Math.max(props.lines ?? 2, 1));

// An author height wins; without one the bars decide, so `skeleton(lines: 3)` is a complete
// declaration.
const style = computed(() => (props.height === undefined ? undefined : { height: props.height }));

// With a height the bars grow to fill it; without one they keep their natural line height. Bars
// clumped at the top of a tall box read as half-drawn, and spread apart they read as separate
// rules. v5 draws one block of the declared height, so a segmented version of that block is the
// honest generalisation, and at a table's proportions the segments read as its rows.
// A card shape takes v5's 8rem when nothing else sizes it.
const cardStyle = computed(() => ({ height: props.height ?? (props.shape === "card" ? "8rem" : undefined) }));

const barHeight = computed<string>(() => (props.height === undefined ? "h-4" : "min-h-4 flex-1"));
</script>

<template>
    <!-- The widget's own box, line for line in its type sizes, so its height is the widget's. -->
    <div v-if="shape !== undefined" role="status" aria-busy="true" data-slot="region-skeleton" :data-shape="shape" class="h-full">
        <span class="sr-only">{{ label }}</span>
        <Card v-if="shape === 'stat'" class="h-full gap-0 py-4" :style="cardStyle" aria-hidden="true">
            <CardContent class="px-4">
                <div data-slot="skeleton-line" class="text-sm font-medium"><Skeleton class="h-[1lh] w-24" /></div>
                <div data-slot="skeleton-line" class="mt-1 text-3xl"><Skeleton class="h-[1lh] w-20" /></div>
                <div v-if="(lines ?? 2) >= 3" data-slot="skeleton-line" class="mt-1 text-xs"><Skeleton class="h-[1lh] w-32" /></div>
                <Skeleton v-if="chart" data-slot="skeleton-chart" class="mt-3 h-10 w-full" />
            </CardContent>
        </Card>
        <Card v-else-if="shape === 'chart'" class="gap-0" :style="cardStyle" aria-hidden="true">
            <CardHeader>
                <CardTitle><Skeleton class="h-[1lh] w-32" /></CardTitle>
            </CardHeader>
            <CardContent>
                <Skeleton data-slot="skeleton-body" class="w-full" :style="{ height: '16rem' }" />
            </CardContent>
        </Card>
        <Card v-else :style="cardStyle" aria-hidden="true" />
    </div>
    <div
        v-else
        role="status"
        aria-busy="true"
        data-slot="region-skeleton"
        class="flex w-full flex-col gap-3"
        :style="style"
    >
        <span class="sr-only">{{ label }}</span>
        <Skeleton
            v-for="bar in bars"
            :key="`region-skeleton-${bar}`"
            aria-hidden="true"
            :class="[
                barHeight,
                // The last bar runs short, which is what makes a stack of equal
                // rules read as a paragraph rather than as a table.
                bar === bars && bars > 1 ? 'w-2/3' : 'w-full',
            ]"
        />
    </div>
</template>
