<script setup lang="ts">
import { useSlots } from "vue";

// The server already expanded this into one `stack` child node per item
// (ADR-0036); it does no per-item resolution of its own and renders its
// children through the ordinary OrielNodeRenderer recursion via the default
// slot, exactly like OrielStack. The only thing it adds is the optional
// group label, a visual divider between items, and the empty state below.
defineOptions({ inheritAttrs: false });

defineProps<{
    label?: string;
    // Suppresses the group label visually, keeping it as an accessible name,
    // the same v5 semantics OrielEntryFrame carries for a leaf entry.
    hiddenLabel?: boolean;
    // Rendered only when the collection expanded to nothing. Read here rather
    // than in the frame because a repeatable has no frame: it names no scalar
    // value of its own, so its "blank" is the absence of children.
    placeholder?: string;
}>();

const slots = useSlots();

/**
 * An empty collection emits NO `children` key at all (canonical
 * minimisation), and OrielNodeRenderer only installs a default slot when
 * there is at least one child, so an absent default slot IS the empty state.
 * Nothing about item count has to cross the wire for this to be decidable.
 */
function isEmpty(): boolean {
    return slots.default === undefined;
}
</script>

<template>
    <div data-slot="repeatable-entry">
        <div
            v-if="label"
            data-slot="repeatable-entry-label"
            :class="hiddenLabel ? 'sr-only' : 'text-sm font-medium text-muted-foreground'"
        >
            {{ label }}
        </div>
        <!-- An empty collection with no placeholder renders nothing at all,
             matching what a blank leaf entry does with no placeholder. -->
        <div v-if="isEmpty() && placeholder !== undefined" class="mt-1" data-slot="repeatable-entry-placeholder">
            {{ placeholder }}
        </div>
        <!-- divide-y borders only BETWEEN items (never before the first or
             after the last), so no first-child exception is needed here. -->
        <div
            v-else-if="!isEmpty()"
            class="mt-1 flex flex-col gap-4 divide-y divide-border"
            data-slot="repeatable-entry-items"
        >
            <slot />
        </div>
    </div>
</template>
