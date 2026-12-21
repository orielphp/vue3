<script setup lang="ts">
import { computed, provide, type HTMLAttributes } from "vue";
import { Badge } from "@/components/ui/badge";
import { badgeFillKey, solidFillColor, surfaceColor } from "@/lib/colorVariant";

// inheritAttrs off so any undeclared wire prop never leaks onto the DOM.
defineOptions({ inheritAttrs: false });

// `class` is declared because inheritAttrs is off and a caller's class would otherwise be dropped.
// It routes into the vendored Badge's cn() merge, so a weight or size tuner lands on a badge cell
// with tailwind-merge resolving it against the cva defaults.
const props = defineProps<{
    color?: string;
    class?: HTMLAttributes["class"];
    /** The base `extraAttributes()`: the author's bag, bound last on the badge. */
    extraAttributes?: Record<string, unknown>;
}>();

const surface = computed(() => surfaceColor(props.color, "badge"));

provide(badgeFillKey, computed(() => solidFillColor(props.color)));
</script>

<template>
    <Badge :variant="surface.variant" :class="[surface.class, props.class]" v-bind="extraAttributes"><slot /></Badge>
</template>
