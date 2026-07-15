<script setup lang="ts">
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { surfaceColor } from "../lib/colorVariant";

// inheritAttrs off so any undeclared wire prop never leaks onto the DOM.
defineOptions({ inheritAttrs: false });

const props = defineProps<{ color?: string }>();

const surface = computed(() => surfaceColor(props.color, "badge"));
</script>

<template>
    <Badge :variant="surface.variant" :class="surface.class"><slot /></Badge>
</template>
