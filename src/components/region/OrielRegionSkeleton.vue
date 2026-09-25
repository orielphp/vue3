<script setup lang="ts">
import { computed } from "vue";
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
    /** How many shimmer bars to draw. */
    lines?: number;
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
const barHeight = computed<string>(() => (props.height === undefined ? "h-4" : "min-h-4 flex-1"));
</script>

<template>
    <div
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
