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
    // { value, alt } per ADR-0024 D2/D5, the same shape a table's image
    // column cell already carries (alt is required there and here alike).
    value: unknown;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    tooltip?: string;
    // ADR-0036 E1: url()/action() ship on every entry, unconditionally.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /** ADR-0085, forwarded to `OrielEntryFrame`'s own `<dl>`; see its doc comment. */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    circular?: boolean;
    size?: string;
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
        <OrielTableCell :column="{ key: label, type: 'image', circular, size, tooltip }" :value="value" />
    </OrielEntryFrame>
</template>
