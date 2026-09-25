<script setup lang="ts">
/**
 * A repeater item boundary. OrielRepeater renders each item itself, so this adapter is reached
 * only when a `repeater-item` node appears outside a repeater: malformed input, for which the
 * tolerant runtime renders the fields it holds.
 */
</script>

<template>
    <div class="flex flex-col gap-4" data-slot="oriel-repeater-item-orphan">
        <slot />
    </div>
</template>
