<script setup lang="ts">
import { ref } from "vue";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { fireAction, type OrielActionProps, useActionContext } from "@/composables/orielAction";
import { opensModal, resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { useOrielMount } from "@/composables/orielMount";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";

/** One action of a `user-menu.profile.*` hook as a menu item. Internal: never registered or exported. */
const props = defineProps<{ node: OrielNode }>();
const emit = defineEmits<{ select: [] }>();

const processing = ref(false);
const context = useActionContext();
const { open } = useOrielModals();
const mount = useOrielMount();

const actionProps = (): OrielActionProps => (props.node.props ?? {}) as OrielActionProps;

const icon = () => {
    const name = actionProps().icon;

    return name === undefined ? null : resolveIcon(name);
};

function select(): void {
    emit("select");

    if (opensModal(props.node) && props.node.props?.opensAfterMount === true) {
        mount(props.node, processing, (answer) => open(props.node, undefined, undefined, undefined, context.parent, answer));
    } else if (opensModal(props.node)) {
        open(props.node, resolvePrefillUrl(props.node), undefined, undefined, context.parent);
    } else {
        fireAction(actionProps(), processing, context);
    }
}
</script>

<template>
    <DropdownMenuItem v-bind="actionProps().extraAttributes" :disabled="Boolean(actionProps().disabled) || processing" data-slot="shell-user-menu-hook-item" @select="select">
        <component :is="icon()" v-if="icon() !== null" aria-hidden="true" />
        {{ actionProps().label }}
    </DropdownMenuItem>
</template>
