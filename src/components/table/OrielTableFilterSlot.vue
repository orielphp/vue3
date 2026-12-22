<script setup lang="ts">
import { computed, inject } from "vue";
import { filterSlotKey } from "@/composables/orielTableFilterSlot";
import type { OrielNode } from "@/protocol";

// Where filtersFormSchema() places one filter: the filter form's own cell for the named filter. A
// name no filter answers to draws nothing, as the form never draws a filter the page did not send.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{ node: OrielNode }>();

const slot = inject(filterSlotKey, undefined);
const filter = computed(() => slot?.filters.value.find((candidate) => candidate.name === props.node.props?.name));
</script>

<template>
    <component :is="slot.cell" v-if="slot && filter" :filter="filter" />
</template>
