<script setup lang="ts">
import type { OrielAffixProps } from "@/lib/fieldProps";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import { computed, ref } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isBlank } from "@/lib/entryDisplay";
import type { OrielNode } from "@/protocol";

// inheritAttrs off so any undeclared wire prop never leaks onto the DOM; the
// value renders entirely through OrielEntryFrame and OrielTableCell.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<OrielAffixProps & {
    /** The raw wire node, for its extra-content slots (ADR-0081). */
    node?: OrielNode;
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
    /** ADR-0085, forwarded to `OrielEntryFrame`'s own `<dl>`; see its doc comment. */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    badge?: boolean;
    color?: string;
    limit?: number;
    // The ADR-0049 display tuners. An entry declares the same statics a text
    // COLUMN does and renders them through the same cell, so the two surfaces
    // cannot drift; only the wire shape differs (entry props, not a column).
    weight?: string;
    size?: string;
    icon?: string;
    iconPosition?: string;
    iconColor?: string;
    words?: number;
    copyable?: boolean;
    copyMessage?: string;
    listWithLineBreaks?: boolean;
    bulleted?: boolean;
    limitList?: number;
    expandableLimitedList?: boolean;}>();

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
        <OrielAffixes
            :prefix="prefix"
            :suffix="suffix"
            :prefix-icon="prefixIcon"
            :suffix-icon="suffixIcon"
            :prefix-icon-color="prefixIconColor"
            :suffix-icon-color="suffixIconColor"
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
            <!-- The label doubles as the cell's key, which is what names a copy
                 trigger ("Copy Email"): an entry has no column key of its own. -->
            <OrielTableCell
                v-else
                :column="{
                    key: label,
                    type: 'text',
                    badge,
                    color,
                    limit,
                    tooltip,
                    weight,
                    size,
                    icon,
                    iconPosition,
                    iconColor,
                    words,
                    copyable,
                    copyMessage,
                }"
                :value="value"
            />
        </OrielAffixes>
    </OrielEntryFrame>
</template>
