<script setup lang="ts">
import { Badge } from "@/components/ui/badge";

// Wire props are undeclared here (the tone/color vocabulary is a pending
// ADR), so they arrive as attrs; never let them leak onto the DOM.
defineOptions({ inheritAttrs: false });
</script>

<template>
    <Badge><slot /></Badge>
</template>
