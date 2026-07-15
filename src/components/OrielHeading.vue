<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ level?: number; content?: string }>();

// Literal class strings per level; never constructed, so the consumer's
// Tailwind scanner can see them in the built output.
const HEADING_CLASSES: Record<number, string> = {
    1: "text-3xl font-bold",
    2: "text-2xl font-semibold",
    3: "text-xl font-semibold",
    4: "text-lg font-semibold",
    5: "text-base font-semibold",
    6: "text-sm font-semibold",
};

const level = computed(() => {
    return typeof props.level === "number" && Number.isFinite(props.level)
        ? Math.min(6, Math.max(1, Math.trunc(props.level)))
        : 2;
});
</script>

<template>
    <component :is="'h' + level" class="text-foreground font-heading" :class="HEADING_CLASSES[level]">{{ content }}</component>
</template>
