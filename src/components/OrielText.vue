<script setup lang="ts">
import { computed } from "vue";
import { textColor } from "../lib/colorVariant";

// A span, not a paragraph: text nodes also appear inline (a badge's label
// is a child text node); block layout comes from the containers. Color is
// inherited by default so context decides it (a badge label must take the
// variant foreground); an explicit wire color (ADR-0010) maps to a semantic
// text token, and an unset color stays inherited.
const props = defineProps<{ content?: string; color?: string }>();

const colorClass = computed(() => textColor(props.color, "text"));
</script>

<template>
    <span :class="colorClass">{{ content }}</span>
</template>
