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
    /** The raw wire node, for its extra-content slots (ADR-0081). */
    node?: OrielNode;
    label: string;
    hiddenLabel?: boolean;
    // An ordered Array<{ key, value }>, already resolved server-side; distinct
    // from OrielKeyValue's editable object-keyed form field (ADR-0027 D8).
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
        :blank="blank"
        :placeholder="placeholder"
        :align="align"
        :wrap="wrap"
        :url="url"
        :url-in-new-tab="urlInNewTab"
        :action="action"
        :extra-entry-wrapper-attributes="extraEntryWrapperAttributes"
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
            A nested <dl>: the outer entry's <dt> names the whole set (e.g.
            "Metadata") and this inner list pairs each row's own key with its
            own value, the same term/description relationship one level deeper.
        -->
        <dl class="grid grid-cols-2 gap-x-4 gap-y-1" data-slot="key-value-entry-list">
            <template v-for="(row, index) in rows" :key="index">
                <dt data-slot="key-value-entry-key" class="text-muted-foreground">{{ row.key }}</dt>
                <dd data-slot="key-value-entry-value">{{ row.value }}</dd>
            </template>
        </dl>
    </OrielEntryFrame>
</template>
