<script setup lang="ts">
import { computed } from "vue";

/**
 * The box v5's base `extraAttributes()` lands on for a field whose control Oriel draws bare (the
 * textarea, the currency input, the repeater and builder lists): drawn only while the author set a
 * bag, so a field without one keeps exactly its own DOM. Internal, never registered or exported.
 */
const props = defineProps<{ extraAttributes?: Record<string, unknown> }>();

const bagged = computed(() => props.extraAttributes !== undefined && Object.keys(props.extraAttributes).length > 0);
</script>

<template>
    <slot v-if="!bagged" />

    <div v-else v-bind="extraAttributes" class="flex w-full min-w-0 flex-col gap-2"><slot /></div>
</template>
