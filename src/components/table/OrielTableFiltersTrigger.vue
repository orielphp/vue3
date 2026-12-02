<script setup lang="ts">
import type { Component } from "vue";
import { Button } from "@/components/ui/button";

// The icon only filters trigger and its active count, drawn by the popover, the dialog and the
// block toggle alike. The caller's attributes (type, aria-expanded, click) reach the button, but its
// data-slot is fixed here: a reka as-child trigger would otherwise overwrite it with its own.
defineOptions({ inheritAttrs: false });

defineProps<{ label: string; icon: Component | null; count: number }>();
</script>

<template>
    <Button v-bind="{ ...$attrs, 'data-slot': 'table-filters-trigger' }" variant="outline" size="icon" class="relative" :aria-label="label" :title="label">
        <component :is="icon" class="size-4" />
        <span
            v-if="count > 0"
            data-slot="table-filters-count"
            class="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground"
        >
            {{ count }}
        </span>
    </Button>
</template>
