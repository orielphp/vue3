<script setup lang="ts">
// A span, not a paragraph: text nodes also appear inline (a badge's label
// is a child text node); block layout comes from the containers.
defineProps<{ content?: string }>();
</script>

<template>
    <span class="text-muted-foreground">{{ content }}</span>
</template>
