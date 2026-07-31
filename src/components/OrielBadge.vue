<script setup lang="ts">
import { computed, type HTMLAttributes } from "vue";
import { Badge } from "@/components/ui/badge";
import { surfaceColor } from "@/lib/colorVariant";

// inheritAttrs off so any undeclared wire prop never leaks onto the DOM.
defineOptions({ inheritAttrs: false });

// `class` is declared rather than left to fall through, because inheritAttrs is
// off: a caller-supplied class would otherwise be dropped silently. Declaring it
// routes it into the vendored Badge's own cn() merge, which is what lets the
// ADR-0049 text tuners (a weight, a size) land on a badge cell as well as a
// plain one, with tailwind-merge resolving them against the cva defaults.
const props = defineProps<{ color?: string; class?: HTMLAttributes["class"] }>();

const surface = computed(() => surfaceColor(props.color, "badge"));
</script>

<template>
    <Badge :variant="surface.variant" :class="[surface.class, props.class]"><slot /></Badge>
</template>
