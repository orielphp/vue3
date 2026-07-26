<script setup lang="ts">
// The server already expanded this into one `stack` child node per item
// (ADR-0036); it does no per-item resolution of its own and renders its
// children through the ordinary OrielNodeRenderer recursion via the default
// slot, exactly like OrielStack. The only thing it adds is the optional
// group label and a visual divider between items.
defineOptions({ inheritAttrs: false });

defineProps<{ label?: string }>();
</script>

<template>
    <div data-slot="repeatable-entry">
        <div v-if="label" data-slot="repeatable-entry-label" class="text-sm font-medium text-muted-foreground">
            {{ label }}
        </div>
        <!-- divide-y borders only BETWEEN items (never before the first or
             after the last), so no first-child exception is needed here. -->
        <div class="mt-1 flex flex-col gap-4 divide-y divide-border" data-slot="repeatable-entry-items">
            <slot />
        </div>
    </div>
</template>
