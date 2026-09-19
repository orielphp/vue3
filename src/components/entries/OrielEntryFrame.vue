<script setup lang="ts">
import { computed } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { alignWrapClasses } from "@/lib/entryDisplay";
import type { OrielNode } from "@/protocol";

/**
 * The shared label/value frame every leaf infolist entry (ADR-0036) wraps its
 * own value renderer in: text, icon, image, color, and key-value all differ
 * only in what fills the <slot>, not in how the label pairs with it. Never
 * registered, never exported (ADR-0016 internal decomposition), the same
 * status as the table's own internal children under `table/`.
 *
 * A real <dl>/<dt>/<dd> pairing is used rather than two plain elements joined
 * by aria-labelledby: a definition list IS the semantic element for a
 * term/description pair, it needs no generated id to wire the association, and
 * it degrades to plain readable text with no assistive technology at all.
 */
const props = defineProps<{
    label: string;
    // v5-exact suppression: the <dt> STAYS, carrying the definition-list
    // pairing and the accessible name, and goes visually hidden (v5's wrapper
    // emits its own label element with `fi-sr-only` for the same reason).
    // Dropping the term would leave a <dd> with nothing to describe, which is
    // both invalid and unreadable to a screen reader.
    hiddenLabel?: boolean;
    blank: boolean;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
    // ADR-0036 E1: url() and action() ship on an entry, matching v5, and
    // unconditionally, unlike a table cell (ADR-0033's anchor precedence
    // exists to stop a cell anchor nesting inside a ROW anchor; an infolist
    // has no row anchor, so nothing ever competes for either one). action
    // wins when an author sets both, mirroring the table's own cellWrapper
    // precedence (lib/cellWrapper.ts's wrapperFor checks action first).
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /**
     * `extraEntryWrapperAttributes()` (ADR-0085), RAW like every other attribute
     * bag in the family (ADR-0083 D1): no filtering, escaping or allow-listing,
     * an `onclick` key is the channel working as designed. Placed on THIS `<dl>`
     * only, never on the value markup the default slot fills.
     *
     * Bound AFTER `data-slot="entry"`, which is the family's one collision rule:
     * the author's key wins, and `class` concatenates because Vue merges class
     * bindings rather than picking a winner. This element could have had the
     * other rule for free, being a plain `<dl>` — it takes this one so that all
     * five landing points answer the same way, since `fields/OrielFieldFrame.vue`
     * wraps in a shadcn COMPONENT whose internal `role` and `data-slot` a
     * parent-supplied attribute outranks whatever the template order, making
     * "the frame wins" reachable there only by stripping names. The rule and its
     * cost are on `fields/OrielFieldFrame.vue` and in ADR-0085.
     */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    /**
     * The wire node's named slots, carrying v5's EIGHT entry extra-content
     * positions (ADR-0081). A Field has ten; an entry displays a resolved value
     * and has no error message to sit around, so the two error-message
     * positions are absent here exactly as they are absent from v5's own
     * `Entry.php:40-54` against `Field.php:47-65`.
     *
     * The four label positions render INSIDE the `<dt>` and the four content
     * positions INSIDE the `<dd>`, which is what keeps the definition list
     * valid: HTML permits only `<dt>`, `<dd>` and grouping `<div>`s as children
     * of a `<dl>`, so an arbitrary node placed between them would be invalid
     * markup. Both are flow-content containers, so any node is at home in
     * either, and an entry declaring no extra content emits byte-identical DOM
     * to what it emitted before this existed.
     */
    slots?: Record<string, OrielNode[]>;
}>();

/** A position's nodes, or an empty list. Absent slots minimise away on the wire. */
function at(position: string): OrielNode[] {
    return props.slots?.[position] ?? [];
}

const valueClass = computed(() => alignWrapClasses(props.align, props.wrap));

/**
 * Stripped back to a link affordance so a value beside plain text does not
 * read as a stray button in the middle of a detail page. This mirrors
 * OrielTableCellAction's own CELL_ACTION_BASE treatment (ADR-0033 L2); it is
 * restated here rather than imported because that constant is private to its
 * own internal component, and the two call sites are independent styling
 * decisions that happen to agree, not one shared rule.
 */
const ACTION_TRIGGER_CLASS =
    "h-auto w-auto justify-start border-0 bg-transparent dark:bg-transparent p-0 font-normal underline-offset-4 shadow-none hover:bg-transparent dark:hover:bg-transparent hover:underline";
</script>

<template>
    <dl data-slot="entry" v-bind="extraEntryWrapperAttributes">
        <dt data-slot="entry-label" :class="hiddenLabel ? 'sr-only' : undefined">
            <OrielNodeRenderer v-for="node in at('above-label')" :key="node.key" :node="node" />
            <OrielNodeRenderer v-for="node in at('before-label')" :key="node.key" :node="node" />{{ label }}<OrielNodeRenderer
                v-for="node in at('after-label')"
                :key="node.key"
                :node="node"
            />
            <OrielNodeRenderer v-for="node in at('below-label')" :key="node.key" :node="node" />
        </dt>
        <dd data-slot="entry-value" :class="valueClass">
            <OrielNodeRenderer v-for="node in at('above-content')" :key="node.key" :node="node" />
            <OrielNodeRenderer v-for="node in at('before-content')" :key="node.key" :node="node" />
            <!--
                Three mutually exclusive wrappers, chosen once, the same
                one-decision shape OrielTableCellContent uses for a cell
                (ADR-0033 L1): an action button, a link, or nothing. Each
                branch repeats the two-line blank/placeholder pair rather than
                factoring it out, matching that component's own precedent of
                repeating its cell markup per branch instead of abstracting it.
            -->
            <!-- OrielAction declares inheritAttrs:false, so data-slot would be
                 dropped on it directly; the wrapping span carries it instead,
                 the same pattern OrielTableCellAction uses for the same reason. -->
            <span v-if="action" data-slot="entry-action" class="contents">
                <OrielAction :node="action" :class="ACTION_TRIGGER_CLASS">
                    <template #content>
                        <span v-if="blank && placeholder !== undefined" data-slot="entry-placeholder">{{ placeholder }}</span>
                        <slot v-else-if="!blank" />
                    </template>
                </OrielAction>
            </span>
            <a
                v-else-if="url !== undefined"
                :href="url"
                :target="urlInNewTab ? '_blank' : undefined"
                :rel="urlInNewTab ? 'noopener noreferrer' : undefined"
                class="underline-offset-4 hover:underline"
                data-slot="entry-link"
            >
                <span v-if="blank && placeholder !== undefined" data-slot="entry-placeholder">{{ placeholder }}</span>
                <slot v-else-if="!blank" />
            </a>
            <template v-else>
                <!-- A blank value with no placeholder renders nothing at all
                     (ADR-0036): not an empty string node, not a dash, nothing. -->
                <span v-if="blank && placeholder !== undefined" data-slot="entry-placeholder">{{ placeholder }}</span>
                <slot v-else-if="!blank" />
            </template>
            <OrielNodeRenderer v-for="node in at('after-content')" :key="node.key" :node="node" />
            <OrielNodeRenderer v-for="node in at('below-content')" :key="node.key" :node="node" />
        </dd>
    </dl>
</template>
