<script setup lang="ts">
// An ordinary container (ADR-0036): it carries no props of its own, so its
// children (entry nodes and/or layout containers alike) render through the
// normal OrielNodeRenderer recursion via the default slot, the same as
// OrielStack; the vertical flex just spaces the entries out visually.
defineOptions({ inheritAttrs: false });
</script>

<template>
    <div class="flex flex-col gap-4" data-slot="infolist">
        <slot />
    </div>
</template>
