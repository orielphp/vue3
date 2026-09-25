<script setup lang="ts">
/**
 * A builder block boundary. OrielBuilder renders each block itself, so this adapter is reached
 * only when a `builder-item` node appears outside a builder: malformed input, for which the
 * tolerant runtime renders the fields it holds rather than dropping them.
 */
</script>

<template>
    <div class="flex flex-col gap-4" data-slot="oriel-builder-item-orphan">
        <slot />
    </div>
</template>
