<script setup lang="ts">
// The element v5 binds a column's base extraAttributes() on: the div that holds the column's
// content, inside the cell and inside any row or cell link. Oriel draws that content as a
// fragment, so this div exists only while the author set a bag, and a column with none draws
// exactly what it did before.
defineOptions({ inheritAttrs: false });

defineProps<{
    bag?: Record<string, unknown>;
}>();
</script>

<template>
    <div v-if="bag" v-bind="bag"><slot /></div>
    <slot v-else />
</template>
