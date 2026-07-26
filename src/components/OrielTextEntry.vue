<script setup lang="ts">
import { computed, ref } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isBlank } from "@/lib/entryDisplay";
import type { OrielNode } from "@/protocol";

// inheritAttrs off so any undeclared wire prop never leaks onto the DOM; the
// value renders entirely through OrielEntryFrame and OrielTableCell.
defineOptions({ inheritAttrs: false });

const props = defineProps<{
    label: string;
    hiddenLabel?: boolean;
    value: unknown;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    tooltip?: string;
    // ADR-0036 E1: url()/action() ship on every entry, unconditionally.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    badge?: boolean;
    color?: string;
    limit?: number;
    listWithLineBreaks?: boolean;
    bulleted?: boolean;
    limitList?: number;
    expandableLimitedList?: boolean;
}>();

const blank = computed(() => isBlank(props.value));

// An array only renders as a list when the author opted into one of the two
// list treatments; without either, it falls through to OrielTableCell, which
// stringifies it exactly like any other non-list scalar (ADR-0002 tolerance
// rather than a bespoke default).
const asList = computed(
    () => Array.isArray(props.value) && (props.listWithLineBreaks === true || props.bulleted === true),
);

const items = computed<string[]>(() => (Array.isArray(props.value) ? props.value.map((item) => String(item)) : []));

const expanded = ref(false);

const visibleCount = computed(() =>
    typeof props.limitList === "number" && props.limitList > 0 ? props.limitList : items.value.length,
);

// The count hidden at the COLLAPSED cut, kept stable across the toggle so the
// "N more" figure does not change once the button is showing "Show less".
const hiddenCount = computed(() => Math.max(items.value.length - visibleCount.value, 0));

const visibleItems = computed(() => (expanded.value ? items.value : items.value.slice(0, visibleCount.value)));

const showToggle = computed(() => props.expandableLimitedList === true && hiddenCount.value > 0);

function toggle(): void {
    expanded.value = !expanded.value;
}
</script>

<template>
    <OrielEntryFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :blank="blank"
        :placeholder="placeholder"
        :align="align"
        :wrap="wrap"
        :url="url"
        :url-in-new-tab="urlInNewTab"
        :action="action"
    >
        <template v-if="asList">
            <ul v-if="bulleted" class="list-disc space-y-1 ps-5" data-slot="entry-list">
                <li v-for="(item, index) in visibleItems" :key="index">{{ item }}</li>
            </ul>
            <!-- listWithLineBreaks without bulleted: plain lines, no markers. -->
            <div v-else class="flex flex-col" data-slot="entry-list">
                <span v-for="(item, index) in visibleItems" :key="index">{{ item }}</span>
            </div>
            <!--
                A real <button>, not a link styled to look like one: it toggles
                local state rather than navigating, so it needs button
                semantics and keyboard activation, not anchor ones. The visible
                text IS the accessible name, so "Show :n more" already answers
                how many more there are without a separate aria-label.
            -->
            <button
                v-if="showToggle"
                type="button"
                class="mt-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                :aria-expanded="expanded"
                data-slot="entry-list-toggle"
                @click="toggle"
            >
                {{ expanded ? "Show less" : `Show ${hiddenCount} more` }}
            </button>
        </template>
        <OrielTableCell v-else :column="{ key: label, type: 'text', badge, color, limit, tooltip }" :value="value" />
    </OrielEntryFrame>
</template>
