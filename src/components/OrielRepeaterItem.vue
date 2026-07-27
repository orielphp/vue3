<script setup lang="ts">
/**
 * A repeater item boundary (ADR-0043 N1).
 *
 * OrielRepeater reads its own `children` and renders each item itself, so this
 * adapter is reached only when a `repeater-item` node turns up outside a
 * repeater. That is malformed input rather than a use case, and the tolerant
 * runtime renders the fields it holds instead of dropping them on the floor.
 */
</script>

<template>
    <div class="flex flex-col gap-4" data-slot="oriel-repeater-item-orphan">
        <slot />
    </div>
</template>
