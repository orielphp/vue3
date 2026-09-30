<script setup lang="ts">
import { computed, provide } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import type { OrielActionProps } from "@/composables/orielAction";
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
    onFire: (action: OrielActionProps, processing: Ref<boolean>, position: number) => void;
}>();

provide(orielItemActionKey, {
    fire: (action, processing) => {
        if (props.disabled === true) {
            return;
        }

        props.onFire(action, processing, props.position);
    },
});

const GHOST = "h-7 gap-1 px-2 text-xs bg-transparent text-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted/50";
const COLORED = "h-7 gap-1 px-2 text-xs";

const drawn = computed(() =>
    props.actions.map((node) => ({
        node: props.disabled === true ? { ...node, props: { ...node.props, disabled: true } } : node,
        class: node.props?.color === undefined ? GHOST : COLORED,
    })),
);
</script>

<template>
    <div class="flex flex-wrap items-center justify-end gap-1" data-slot="oriel-item-actions">
        <OrielAction v-for="(entry, index) in drawn" :key="entry.node.key ?? index" :node="entry.node" :class="entry.class" />
    </div>
</template>
