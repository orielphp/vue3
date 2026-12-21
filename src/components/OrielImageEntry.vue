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
    // { value, alt }, the shape a table's image cell carries, alt required on both.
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
    circular?: boolean;
    /** v5's square(): with no width set, the width is the height. */
    square?: boolean;
    size?: string;
    /** One side alone, set when the two sides differ; `size` carries equal sides. */
    imageWidth?: string;
    imageHeight?: string;
    /** Forwarded to the <img> through the cell; the author's raw bag. */
    extraImgAttributes?: Record<string, unknown>;
    // The stack geometry. limit() and its counter are applied on the server, into the value.
    stacked?: boolean;
    overlap?: number;
    ring?: number;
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
        <OrielTableCell :column="{ key: label, type: 'image', entry: true, circular, square, size, imageWidth, imageHeight, tooltip, extraImgAttributes, stacked, overlap, ring }" :value="value" />
    </OrielEntryFrame>
</template>
