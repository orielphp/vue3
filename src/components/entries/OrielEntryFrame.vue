<script setup lang="ts">
import { computed } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { alignWrapClasses, BESIDE_ENTRY, BESIDE_VALUE } from "@/lib/entryDisplay";
import { navigableUrl } from "@/lib/navigableUrl";
import type { OrielNode } from "@/protocol";

/**
 * The shared label and value frame every leaf infolist entry wraps its value renderer in: text,
 * icon, image, colour and key-value differ only in what fills the <slot>. Internal, never
 * registered or exported, like the table's children under `table/`.
 *
 * A real <dl>, <dt> and <dd> rather than two elements joined by aria-labelledby: a definition list
 * is the semantic element for a term and description pair, needs no generated id, and degrades to
 * plain readable text.
 */
const props = defineProps<{
    label: string;
    // v5's suppression: the <dt> stays, carrying the pairing and the accessible name, visually
    // hidden (v5 emits its label with `fi-sr-only`). Dropping the term would leave a <dd>
    // describing nothing, invalid and unreadable to a screen reader.
    hiddenLabel?: boolean;
    // The server's resolved `inlineLabel` cascade: label and value side by side from `sm` up, the
    // value taking two thirds as a field's control does, stacked below it.
    inlineLabel?: boolean;
    blank: boolean;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    // url() and action() ship on an entry, as in v5, unconditionally, unlike a table cell: anchor
    // precedence exists to stop a cell anchor nesting in a row anchor, and an infolist has none.
    // action wins when both are set, as wrapperFor checks action first.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /**
     * `extraEntryWrapperAttributes()`, raw like every attribute bag here: no filtering, escaping
     * or allow-listing, so an `onclick` key is the channel working as designed. Placed on this
     * `<dl>` only, never on the value markup the slot fills.
     *
     * Bound after `data-slot="entry"`, the family's one collision rule: the author's key wins, and
     * `class` concatenates. A plain `<dl>` could have taken the other rule, but all landing points
     * answer the same way because `fields/OrielFieldFrame.vue` wraps a shadcn component whose
     * internal attributes a parent-supplied one always outranks; see that file.
     */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    /**
     * The base `extraAttributes()`, v5's bag on the element that holds the entry's content, which
     * is this value element. Bound after the data-slot and the class, so the author's key wins
     * and `class` concatenates.
     */
    extraAttributes?: Record<string, unknown>;
    /**
     * The node's named slots, carrying v5's eight entry extra-content positions. A Field has ten;
     * an entry has no error message, so the two error positions are absent, as in v5's `Entry`
     * against `Field`.
     *
     * The four label positions render inside the `<dt>` and the four content positions inside the
     * `<dd>`, keeping the list valid: a `<dl>` may hold only `<dt>`, `<dd>` and grouping `<div>`s.
     * Both are flow-content containers, so any node fits, and an entry with no extra content emits
     * the same DOM as without.
     */
    slots?: Record<string, OrielNode[]>;
}>();

/** A position's nodes, or an empty list; absent slots are minimised off the wire. */
function at(position: string): OrielNode[] {
    return props.slots?.[position] ?? [];
}

const href = computed(() => navigableUrl(props.url, `entry "${props.label}"`));

const valueClass = computed(() => {
    // Anywhere rather than break-word: a copyable value sits in a button, which takes its width from
    // its longest unbreakable run, and only anywhere shortens that run.
    const aligned = ["wrap-anywhere", ...alignWrapClasses(props.align, props.wrap)];

    return props.inlineLabel === true ? [...aligned, BESIDE_VALUE] : aligned;
});

/**
 * Stripped back to a link affordance so a value beside plain text does not read as a stray button
 * on a detail page. It mirrors OrielTableCellAction's CELL_ACTION_BASE treatment, restated because
 * that constant is private to its component and the two are independent styling decisions that
 * agree.
 */
const ACTION_TRIGGER_CLASS =
    "h-auto w-auto justify-start border-0 bg-transparent dark:bg-transparent p-0 font-normal underline-offset-4 shadow-none hover:bg-transparent dark:hover:bg-transparent hover:underline";
</script>

<template>
    <dl
        data-slot="entry"
        :data-inline-label="inlineLabel ? 'true' : undefined"
        :class="inlineLabel ? BESIDE_ENTRY : undefined"
        v-bind="extraEntryWrapperAttributes"
    >
        <dt data-slot="entry-label" :class="hiddenLabel ? 'sr-only' : undefined">
            <OrielNodeRenderer v-for="node in at('above-label')" :key="node.key" :node="node" />
            <OrielNodeRenderer v-for="node in at('before-label')" :key="node.key" :node="node" />{{ label }}<OrielNodeRenderer
                v-for="node in at('after-label')"
                :key="node.key"
                :node="node"
            />
            <OrielNodeRenderer v-for="node in at('below-label')" :key="node.key" :node="node" />
        </dt>
        <dd data-slot="entry-value" :class="valueClass" v-bind="extraAttributes">
            <OrielNodeRenderer v-for="node in at('above-content')" :key="node.key" :node="node" />
            <OrielNodeRenderer v-for="node in at('before-content')" :key="node.key" :node="node" />
            <!--
              Three exclusive wrappers, chosen once, as OrielTableCellContent does for a cell: an
              action button, a link, or nothing. Each branch repeats the blank and placeholder
              pair, as that component does.
            -->
            <!--
              OrielAction declares inheritAttrs:false and would drop data-slot, so the wrapping
              span carries it, as in OrielTableCellAction.
            -->
            <span v-if="action" data-slot="entry-action" class="contents">
                <OrielAction :node="action" :class="ACTION_TRIGGER_CLASS">
                    <template #content>
                        <span v-if="blank && placeholder !== undefined" data-slot="entry-placeholder">{{ placeholder }}</span>
                        <slot v-else-if="!blank" />
                    </template>
                </OrielAction>
            </span>
            <a
                v-else-if="href !== undefined"
                :href="href"
                :target="urlInNewTab ? '_blank' : undefined"
                :rel="urlInNewTab ? 'noopener noreferrer' : undefined"
                class="underline-offset-4 hover:underline"
                data-slot="entry-link"
            >
                <span v-if="blank && placeholder !== undefined" data-slot="entry-placeholder">{{ placeholder }}</span>
                <slot v-else-if="!blank" />
            </a>
            <template v-else>
                <!--
                  A blank value with no placeholder renders nothing: no empty string node, no
                  dash.
                -->
                <span v-if="blank && placeholder !== undefined" data-slot="entry-placeholder">{{ placeholder }}</span>
                <slot v-else-if="!blank" />
            </template>
            <OrielNodeRenderer v-for="node in at('after-content')" :key="node.key" :node="node" />
            <OrielNodeRenderer v-for="node in at('below-content')" :key="node.key" :node="node" />
        </dd>
    </dl>
</template>
