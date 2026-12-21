<script setup lang="ts">
import { provide, ref } from "vue";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { fireAction, type OrielActionProps, useActionContext } from "@/composables/orielAction";
import { orielRegionNameKey, orielRegionsKey } from "@/composables/orielPage";
import { useOrielHooks } from "@/composables/orielHooks";
import { opensModal, resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { useOrielMount } from "@/composables/orielMount";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";

/**
 * The actions a `user-menu.profile.*` hook sent, drawn as items of the user menu: v5 draws the
 * hook's markup in the menu, and a menu is a list of items, so the point takes actions only (core
 * refuses the rest, and an action that confirms). An item fires as a grouped action does, a plain
 * call or visit or a modal, through the hook's own region. Internal: never registered or exported.
 */
const props = defineProps<{ nodes: OrielNode[]; region: string }>();
const emit = defineEmits<{ select: [] }>();

provide(orielRegionNameKey, props.region);
provide(orielRegionsKey, useOrielHooks().regions);

const processing = ref(false);
const context = useActionContext();
const { open } = useOrielModals();
const mount = useOrielMount();

const actionProps = (node: OrielNode): OrielActionProps => (node.props ?? {}) as OrielActionProps;

const iconOf = (node: OrielNode) => {
    const icon = actionProps(node).icon;

    return icon === undefined ? null : resolveIcon(icon);
};

function select(node: OrielNode): void {
    emit("select");

    if (opensModal(node) && node.props?.opensAfterMount === true) {
        mount(node, processing, (answer) => open(node, undefined, undefined, undefined, context.parent, answer));
    } else if (opensModal(node)) {
        open(node, resolvePrefillUrl(node), undefined, undefined, context.parent);
    } else {
        fireAction(actionProps(node), processing, context);
    }
}
</script>

<template>
    <template v-for="node in nodes" :key="node.key">
        <DropdownMenuItem v-if="node.type === 'action'" v-bind="actionProps(node).extraAttributes" :disabled="Boolean(actionProps(node).disabled) || processing" data-slot="shell-user-menu-hook-item" @select="select(node)">
            <component :is="iconOf(node)" v-if="iconOf(node) !== null" aria-hidden="true" />
            {{ actionProps(node).label }}
        </DropdownMenuItem>
    </template>
</template>
