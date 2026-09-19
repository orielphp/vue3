<script setup lang="ts">
import { computed } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isBlank } from "@/lib/entryDisplay";
import type { OrielNode } from "@/protocol";

defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    /** The raw wire node, for its extra-content slots (ADR-0081). */
    node?: OrielNode;
    label: string;
    hiddenLabel?: boolean;
    // { value, label } per ADR-0034 C1, the same shape a table's colour
    // column cell already carries; copyable/copyMessage mirror its C1b click
    // to copy.
    value: unknown;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    // ADR-0036 E1: url()/action() ship on every entry, unconditionally.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /** ADR-0085, forwarded to `OrielEntryFrame`'s own `<dl>`; see its doc comment. */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    copyable?: boolean;
    copyMessage?: string;
}>();

const blank = computed(() => isBlank(props.value));
</script>

<template>
    <OrielEntryFrame
        :slots="node?.slots"
        :label="label"
        :hidden-label="hiddenLabel"
        :blank="blank"
        :placeholder="placeholder"
        :align="align"
        :wrap="wrap"
        :url="url"
        :url-in-new-tab="urlInNewTab"
        :action="action"
        :extra-entry-wrapper-attributes="extraEntryWrapperAttributes"
    >
        <OrielTableCell :column="{ key: label, type: 'color', copyable, copyMessage }" :value="value" />
    </OrielEntryFrame>
</template>
