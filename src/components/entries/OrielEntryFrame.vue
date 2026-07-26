<script setup lang="ts">
import { computed } from "vue";
import { alignWrapClasses } from "@/lib/entryDisplay";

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
    blank: boolean;
    placeholder?: string;
    align?: string;
    wrap?: boolean;
}>();

const valueClass = computed(() => alignWrapClasses(props.align, props.wrap));
</script>

<template>
    <dl data-slot="entry">
        <dt data-slot="entry-label">{{ label }}</dt>
        <dd data-slot="entry-value" :class="valueClass">
            <!-- A blank value with no placeholder renders nothing at all
                 (ADR-0036): not an empty string node, not a dash, nothing. -->
            <span v-if="blank && placeholder !== undefined" data-slot="entry-placeholder">{{ placeholder }}</span>
            <slot v-else-if="!blank" />
        </dd>
    </dl>
</template>
