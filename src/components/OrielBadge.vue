<script setup lang="ts">
import { computed, type HTMLAttributes } from "vue";
import { Badge } from "@/components/ui/badge";
import { surfaceColor } from "@/lib/colorVariant";

// inheritAttrs off so any undeclared wire prop never leaks onto the DOM.
defineOptions({ inheritAttrs: false });

// `class` is declared because inheritAttrs is off and a caller's class would otherwise be dropped.
// It routes into the vendored Badge's cn() merge, so a weight or size tuner lands on a badge cell
// with tailwind-merge resolving it against the cva defaults.
const props = defineProps<{ color?: string; class?: HTMLAttributes["class"] }>();

const surface = computed(() => surfaceColor(props.color, "badge"));
</script>

<template>
    <Badge :variant="surface.variant" :class="[surface.class, props.class]"><slot /></Badge>
</template>
