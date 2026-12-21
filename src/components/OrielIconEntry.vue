<script setup lang="ts">
import { computed } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isBlank } from "@/lib/entryDisplay";
import type { OrielNode } from "@/protocol";

defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    /** The raw wire node, for its extra-content slots. */
    node?: OrielNode;
    label: string;
    hiddenLabel?: boolean;
    inlineLabel?: boolean;
    // { icon, color?, label }, the shape a table's icon cell carries.
    value: unknown;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    tooltip?: string;
    // url() and action() ship on every entry.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /** Forwarded to `OrielEntryFrame`'s `<dl>`; see its doc comment. */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    /** The base `extraAttributes()`, bound on the frame's value element. */
    extraAttributes?: Record<string, unknown>;
    size?: string;
}>();

const blank = computed(() => isBlank(props.value));
</script>

<template>
    <OrielEntryFrame
        :slots="node?.slots"
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :blank="blank"
        :placeholder="placeholder"
        :align="align"
        :wrap="wrap"
        :url="url"
        :url-in-new-tab="urlInNewTab"
        :action="action"
        :extra-entry-wrapper-attributes="extraEntryWrapperAttributes"
        :extra-attributes="extraAttributes"
    >
        <OrielTableCell :column="{ key: label, type: 'icon', size, tooltip }" :value="value" />
    </OrielEntryFrame>
</template>
