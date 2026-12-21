<script setup lang="ts">
// An ordinary container whose one prop is the author bag: its children, entries and layout containers
// alike, render through the default slot as OrielStack's do; the vertical flex spaces them.
defineOptions({ inheritAttrs: false });

defineProps<{
    /** The base `extraAttributes()`, bound last on the root. */
    extraAttributes?: Record<string, unknown>;
}>();
</script>

<template>
    <div class="flex flex-col gap-4" data-slot="infolist" v-bind="extraAttributes">
        <slot />
    </div>
</template>
