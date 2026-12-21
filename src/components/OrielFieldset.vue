<script setup lang="ts">
import { computed } from "vue";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import OrielGridContext from "@/components/layout/OrielGridContext";
import OrielWithheldContent from "@/components/region/OrielWithheldContent.vue";
import type { OrielNode } from "@/protocol";

// The fieldset reads each child's columnSpan off the raw node (its content is a grid context), so
// it renders its own subtree.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the fieldset. */
    extraAttributes?: Record<string, unknown>;
    label?: string;
    columns?: number | Record<string, unknown>;
    node: OrielNode;
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);
</script>

<template>
    <FieldSet class="rounded-xl border px-4 py-4" v-bind="extraAttributes">
        <FieldLegend v-if="label" class="px-1">{{ label }}</FieldLegend>
        <OrielWithheldContent v-if="props.node.props?.withheld !== undefined" :node="props.node" />
        <OrielGridContext v-else :nodes="children" :columns="props.columns" :default-columns="2" />
    </FieldSet>
</template>
