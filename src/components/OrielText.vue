<script setup lang="ts">
// A span, not a paragraph: text nodes also appear inline (a badge's label
// is a child text node); block layout comes from the containers. Color is
// inherited so context decides it (a badge label must take the variant
// foreground); a muted body-text treatment is the theming ADR's call.
defineProps<{ content?: string }>();
</script>

<template>
    <span>{{ content }}</span>
</template>
