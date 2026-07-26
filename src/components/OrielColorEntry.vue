<script setup lang="ts">
import { computed } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isBlank } from "@/lib/entryDisplay";

defineOptions({ inheritAttrs: false });

const props = defineProps<{
    label: string;
    // { value, label } per ADR-0034 C1, the same shape a table's colour
    // column cell already carries; copyable/copyMessage mirror its C1b click
    // to copy.
    value: unknown;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    copyable?: boolean;
    copyMessage?: string;
}>();

const blank = computed(() => isBlank(props.value));
</script>

<template>
    <OrielEntryFrame :label="label" :blank="blank" :placeholder="placeholder" :align="align" :wrap="wrap">
        <OrielTableCell :column="{ key: label, type: 'color', copyable, copyMessage }" :value="value" />
    </OrielEntryFrame>
</template>
