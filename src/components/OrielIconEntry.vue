<script setup lang="ts">
import { computed } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isBlank } from "@/lib/entryDisplay";

defineOptions({ inheritAttrs: false });

const props = defineProps<{
    label: string;
    // { icon, color?, label } per ADR-0024 D2, the same shape a table's icon
    // column cell already carries.
    value: unknown;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    tooltip?: string;
    size?: string;
}>();

const blank = computed(() => isBlank(props.value));
</script>

<template>
    <OrielEntryFrame :label="label" :blank="blank" :placeholder="placeholder" :align="align" :wrap="wrap">
        <OrielTableCell :column="{ key: label, type: 'icon', size, tooltip }" :value="value" />
    </OrielEntryFrame>
</template>
