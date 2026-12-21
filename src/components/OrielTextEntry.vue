<script setup lang="ts">
import type { OrielAffixProps } from "@/lib/fieldProps";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import { computed, ref } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isBlank } from "@/lib/entryDisplay";
import type { OrielNode } from "@/protocol";

// inheritAttrs off so an undeclared wire prop never leaks onto the DOM; the value renders through
// OrielEntryFrame and OrielTableCell.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<OrielAffixProps & {
    /** The raw wire node, for its extra-content slots. */
    node?: OrielNode;
    label: string;
    hiddenLabel?: boolean;
    inlineLabel?: boolean;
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
    badge?: boolean;
    color?: string;
    limit?: number;
    // The display tuners. An entry declares the same statics a text column does and renders them
    // through the same cell, so the two cannot drift.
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
    expandableLimitedList?: boolean;
    /** Core's strings for a cut list, the hidden count already in them. Present only when a list is cut. */
    translations?: { moreListItems?: string; expandList?: string; collapseList?: string };
    /** v5's prose(): long text in the typographic treatment a markdown entry gets. */
    prose?: boolean;}>();

const blank = computed(() => isBlank(props.value));

// The label doubles as the cell's key, which names a copy trigger ("Copy Email"), since an entry
// has no column key.
const cellColumn = computed(() => ({
    key: props.label,
    type: "text",
    badge: props.badge,
    color: props.color,
    limit: props.limit,
    tooltip: props.tooltip,
    weight: props.weight,
    size: props.size,
    icon: props.icon,
    iconPosition: props.iconPosition,
    iconColor: props.iconColor,
    words: props.words,
    copyable: props.copyable,
    copyMessage: props.copyMessage,
}));

// An array renders as a list under one of the two list treatments, or as v5's badge per item;
// otherwise OrielTableCell stringifies it like any other scalar.
const asList = computed(
    () => Array.isArray(props.value) && (props.listWithLineBreaks === true || props.bulleted === true || props.badge === true),
);

const items = computed<string[]>(() => (Array.isArray(props.value) ? props.value.map((item) => String(item)) : []));

const expanded = ref(false);

const visibleCount = computed(() =>
    typeof props.limitList === "number" && props.limitList > 0 ? props.limitList : items.value.length,
);

const hiddenCount = computed(() => Math.max(items.value.length - visibleCount.value, 0));

const visibleItems = computed(() => (expanded.value ? items.value : items.value.slice(0, visibleCount.value)));

const showToggle = computed(
    () => props.expandableLimitedList === true && hiddenCount.value > 0 && props.translations?.expandList !== undefined,
);

function toggle(): void {
    expanded.value = !expanded.value;
}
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
        <OrielAffixes
            :slots="node?.slots"
            inline
            :prefix="prefix"
            :suffix="suffix"
            :prefix-icon="prefixIcon"
            :suffix-icon="suffixIcon"
            :prefix-icon-color="prefixIconColor"
            :suffix-icon-color="suffixIconColor"
        >
            <template v-if="asList">
                <ul v-if="bulleted" class="list-disc space-y-1 ps-5" data-slot="entry-list">
                    <li v-for="(item, index) in visibleItems" :key="index">
                        <OrielTableCell v-if="badge" :column="cellColumn" :value="item" />
                        <template v-else>{{ item }}</template>
                    </li>
                </ul>
                <!-- Badges without a line break treatment wrap inline, as v5's do. -->
                <div v-else-if="badge" :class="listWithLineBreaks ? 'flex flex-col items-start gap-1' : 'flex flex-wrap gap-1.5'" data-slot="entry-list">
                    <OrielTableCell v-for="(item, index) in visibleItems" :key="index" :column="cellColumn" :value="item" />
                </div>
                <!-- listWithLineBreaks without bulleted: plain lines, no markers. -->
                <div v-else class="flex flex-col" data-slot="entry-list">
                    <span v-for="(item, index) in visibleItems" :key="index">{{ item }}</span>
                </div>
                <!--
                  A real <button>, not a styled link: it toggles local state rather than
                  navigating. Its visible text is its accessible name, and core's string already
                  says how many.
                -->
                <button
                    v-if="showToggle"
                    type="button"
                    class="mt-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                    :aria-expanded="expanded"
                    data-slot="entry-list-toggle"
                    @click="toggle"
                >
                    {{ expanded ? translations?.collapseList : translations?.expandList }}
                </button>
                <p
                    v-else-if="!expandableLimitedList && hiddenCount > 0 && translations?.moreListItems"
                    class="mt-1 text-sm text-muted-foreground"
                    data-slot="entry-list-more"
                >
                    {{ translations.moreListItems }}
                </p>
            </template>
            <div v-else-if="prose" class="oriel-prose" data-slot="entry-prose">
                <OrielTableCell :column="cellColumn" :value="value" />
            </div>
            <OrielTableCell
                v-else
                :column="cellColumn"
                :value="value"
            />
        </OrielAffixes>
    </OrielEntryFrame>
</template>
