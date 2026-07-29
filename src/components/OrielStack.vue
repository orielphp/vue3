<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ gap?: number }>();

// Interpolated Tailwind classes (gap-6) are not generatable by the
// consumer's scanner; the spacing formula (0.25rem per unit) is applied
// inline instead so any integer works.
const style = computed(() =>
    typeof props.gap === "number" && Number.isFinite(props.gap) && props.gap >= 0
        ? { gap: `${props.gap * 0.25}rem` }
        : undefined,
);
</script>

<template>
    <div data-slot="stack" class="flex flex-col" :style="style">
        <slot />
    </div>
</template>
