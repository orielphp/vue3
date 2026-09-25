<script setup lang="ts">
import { toast } from "vue-sonner";
import type { OrielNode } from "@/protocol";
import OrielAction from "@/components/OrielAction.vue";

/**
 * The description region of a toast that carries actions.
 *
 * vue-sonner's `action` slot renders a plain `<button>` and stringifies what it is given, so a
 * component there would paint "[object Object]"; its `description` slot renders a real dynamic
 * component inside sonner's `[data-description]`. So the toast surface, icon, title, close
 * affordance, swipe and timer stay vue-sonner's, and only this region is ours.
 *
 * The buttons are OrielAction, the component a page or row renders, so confirmation, colour
 * mapping, disabled and processing states, new-tab handling and the Inertia visit are the same
 * code paths. Only the variant default differs, and the server stamps it, as v5 does.
 *
 * The one visual override is `text-current`: the link treatment paints `text-primary`, which fails
 * contrast on a solid status toast (a warning surface), so an in-toast action inherits the toast's
 * foreground and is distinguished by its underline. It rides the existing `class` override through
 * cn(). The underline stays on, since a hover-only underline would leave the action
 * indistinguishable from body text for keyboard and touch readers.
 */
const props = defineProps<{
    /** The notification's id, so an action can dismiss its own toast. */
    toastId: string;
    /** The optional body line, which sonner would otherwise render here. */
    body?: string;
    /** The action nodes, at most two (Notification::MAX_ACTIONS). */
    actions: OrielNode[];
}>();

// Closes on dispatch: the handler's own notification arrives on the visit this dispatch starts, so
// leaving the toast up would stack "Undone" under a live "Undo". Keyed on dispatch rather than the
// trigger click, so a confirming action keeps its dialog, which is a child of this toast.
function onDispatched(): void {
    toast.dismiss(props.toastId);
}
</script>

<template>
    <div class="flex flex-col gap-2">
        <span v-if="body">{{ body }}</span>
        <div class="flex flex-wrap items-center gap-2">
            <OrielAction
                v-for="(action, index) in props.actions"
                :key="action.key ?? index"
                :node="action"
                class="text-current underline"
                @dispatched="onDispatched"
            />
        </div>
    </div>
</template>
