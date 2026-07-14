<script setup lang="ts">
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { colorVariant } from "../lib/colorVariant";

// inheritAttrs off so any undeclared wire prop never leaks onto the DOM.
defineOptions({ inheritAttrs: false });

const props = defineProps<{ color?: string }>();

const variant = computed(() => colorVariant(props.color, "badge"));
</script>

<template>
    <Badge :variant="variant"><slot /></Badge>
</template>
