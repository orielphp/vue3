<script setup lang="ts">
/**
 * A builder block boundary (ADR-0043 B1).
 *
 * OrielBuilder reads its own `children` and renders each block itself, so this
 * adapter is reached only when a `builder-item` node turns up outside a builder.
 * That is malformed input rather than a use case, and the tolerant runtime renders
 * the fields it holds instead of dropping them on the floor.
 */
</script>

<template>
    <div class="flex flex-col gap-4" data-slot="oriel-builder-item-orphan">
        <slot />
    </div>
</template>
