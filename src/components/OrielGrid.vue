<script setup lang="ts">
import { computed } from "vue";
import OrielGridContext from "@/components/layout/OrielGridContext";
import OrielWithheldContent from "@/components/region/OrielWithheldContent.vue";
import type { OrielNode } from "@/protocol";

// The grid must read each child's columnSpan off the raw wire node, so it
// renders its own subtree instead of taking rendered children.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    columns?: number | Record<string, unknown>;
    node: OrielNode;
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);
</script>

<template>
    <OrielWithheldContent v-if="props.node.props?.withheld !== undefined" :node="props.node" />
    <OrielGridContext v-else :nodes="children" :columns="props.columns" :default-columns="2" />
</template>
