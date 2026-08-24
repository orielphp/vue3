<script setup lang="ts">
import { computed } from "vue";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * What a deferred region's own space looks like while its content is in flight
 * (ADR-0070 D3).
 *
 * ## The accessible layer is the feature, not decoration around it
 *
 * The bars carry nothing: they are `aria-hidden`, because a shimmer conveys
 * "something is coming" to a sighted reader and literally nothing to anyone
 * else. The announced text is the whole of what this says, which is why it is
 * server-resolved chrome rather than an English literal in this file.
 *
 * Filament v5 arrived at the same shape and only recently: at v5.6.7 its
 * `loading-section` placeholder was a bare `<div>` with a height and no role,
 * and at v5.7.6 it carries `role="status"`, `aria-busy="true"` and an sr-only
 * label. This is a PORT of that current state rather than a divergence past it.
 * The live consumer this feature was sized against has neither — its two
 * placeholders are unreachable code and nothing near them announces anything.
 *
 * ## Why a wrapper element is allowed here
 *
 * ADR-0039 R3 forbids a region introducing a box that changes layout. That rule
 * is about the ARRIVED state, and it is kept exactly: this element exists only
 * while the content is missing and is gone the moment it lands, so a region's
 * settled DOM is the same fragment it has always been.
 */
const props = defineProps<{
    /** A CSS length for the whole placeholder, or undefined to size from the bars. */
    height?: string;
    /** How many shimmer bars to draw. */
    lines?: number;
    /** The announced busy text, server-resolved. */
    label: string;
}>();

// A hint about shape, never a promise about what lands — the posture OrielTable's
// own skeleton already states for its rows. Two bars is the floor rather than
// one so the block reads as content rather than as a stray rule.
const bars = computed<number>(() => Math.max(props.lines ?? 2, 1));

// An author height wins outright; without one the bars decide, which is what
// makes `skeleton(lines: 3)` a complete declaration on its own.
const style = computed(() => (props.height === undefined ? undefined : { height: props.height }));

// WITH a height the bars GROW to fill it; without one they keep their natural
// line height. The visual review settled this in two passes rather than one, and
// both drafts are worth recording because the middle one looked plausible.
//
// Bars clumped at the top of a tall reserved box read as something half-drawn.
// Spreading them (`justify-between`) fixed that in dark mode and was clearly
// wrong in light, where five hairlines separated by 84px read as five rules
// rather than as content arriving. Growing them is what actually matches the
// reference: v5 draws ONE block of exactly the declared height and fills it, so
// a segmented version of the same block is the honest generalisation, and at a
// table's proportions the segments read as its rows.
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
