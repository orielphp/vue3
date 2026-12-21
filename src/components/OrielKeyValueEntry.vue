<script setup lang="ts">
import { computed } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import { isBlank } from "@/lib/entryDisplay";
import type { OrielNode } from "@/protocol";

defineOptions({ inheritAttrs: false, orielReceivesNode: true });

interface KeyValueRow {
    key: string;
    value: string;
}

const props = defineProps<{
    /** The raw wire node, for its extra-content slots. */
    node?: OrielNode;
    label: string;
    hiddenLabel?: boolean;
    inlineLabel?: boolean;
    // An ordered Array<{ key, value }>, resolved server side; distinct from OrielKeyValue's
    // object-keyed form field.
    value: unknown;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    // url() and action() ship on every entry.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /** Forwarded to `OrielEntryFrame`'s `<dl>`; see its doc comment. */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    /** The base `extraAttributes()`, bound on the frame's value element. */
    extraAttributes?: Record<string, unknown>;
    keyLabel?: string;
    valueLabel?: string;
}>();

const blank = computed(() => isBlank(props.value));

const rows = computed<KeyValueRow[]>(() => (Array.isArray(props.value) ? (props.value as KeyValueRow[]) : []));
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
        <div
            v-if="keyLabel !== undefined || valueLabel !== undefined"
            class="grid grid-cols-2 gap-x-4 text-xs font-medium text-muted-foreground"
            data-slot="key-value-entry-header"
        >
            <span>{{ keyLabel }}</span>
            <span>{{ valueLabel }}</span>
        </div>
        <!--
          A nested <dl>: the outer entry's <dt> names the whole set ("Metadata"), and this inner
          list pairs each row's key with its value, the same term and description relationship one
          level deeper.
        -->
        <dl class="grid grid-cols-2 gap-x-4 gap-y-1" data-slot="key-value-entry-list">
            <template v-for="(row, index) in rows" :key="index">
                <dt data-slot="key-value-entry-key" class="text-muted-foreground">{{ row.key }}</dt>
                <dd data-slot="key-value-entry-value">{{ row.value }}</dd>
            </template>
        </dl>
    </OrielEntryFrame>
</template>
