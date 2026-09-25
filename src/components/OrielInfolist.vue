<script setup lang="ts">
// An ordinary container with no props of its own: its children, entries and layout containers
// alike, render through the default slot as OrielStack's do; the vertical flex spaces them.
defineOptions({ inheritAttrs: false });
</script>

<template>
    <div class="flex flex-col gap-4" data-slot="infolist">
        <slot />
    </div>
</template>
