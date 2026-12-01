<script setup lang="ts">
import { computed, provide } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import type { OrielActionProps } from "@/composables/orielAction";
import type { ItemActionOverrides } from "@/composables/orielItemCollection";
import { orielItemActionKey } from "@/composables/orielItemAction";
import type { OrielNode } from "@/protocol";
import type { Ref } from "vue";

/**
 * The item actions of a repeater or builder, drawn once per item. Each fires through the context
 * this provides, so a click is a non-navigating write for this item's position.
 */
const props = defineProps<{
    actions: readonly OrielNode[];
    position: number;
    disabled?: boolean;
    /** What the server answered for this item: an action hidden here, or the url it opens here. */
    overrides?: ItemActionOverrides;
    onFire: (action: OrielActionProps, processing: Ref<boolean>, position: number, onHalted?: () => void) => void;
}>();

provide(orielItemActionKey, {
    fire: (action, processing, onHalted) => {
        if (props.disabled === true) {
            return;
        }

        props.onFire(action, processing, props.position, onHalted);
    },
});

const GHOST = "h-7 gap-1 px-2 text-xs bg-transparent text-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted/50";
const COLORED = "h-7 gap-1 px-2 text-xs";

const drawn = computed(() =>
    props.actions
        .filter((node) => node.key === undefined || props.overrides?.[node.key]?.hidden !== true)
        .map((node) => {
            const url = node.key === undefined ? undefined : props.overrides?.[node.key]?.url;
            const own = url === undefined ? node.props : { ...node.props, url };

            return {
                node: { ...node, props: props.disabled === true ? { ...own, disabled: true } : own },
                class: node.props?.color === undefined ? GHOST : COLORED,
            };
        }),
);
</script>

<template>
    <div class="flex flex-wrap items-center justify-end gap-1" data-slot="oriel-item-actions">
        <!-- Keyed by the url too: an action reads its props once, so an item whose answer moved the url draws it anew. -->
        <OrielAction v-for="(entry, index) in drawn" :key="`${entry.node.key ?? index}:${entry.node.props?.url ?? ''}`" :node="entry.node" :class="entry.class" />
    </div>
</template>
