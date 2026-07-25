<script setup lang="ts">
import { toast } from "vue-sonner";
import type { OrielNode } from "@/protocol";
import OrielAction from "@/components/OrielAction.vue";

/**
 * The description region of a toast that carries actions (ADR-0035 N3).
 *
 * Why it lives here rather than in vue-sonner's own `action` slot: that slot
 * renders a plain `<button>` and stringifies whatever it is given, so a
 * component handed to it would paint as "[object Object]". Its `description`
 * slot, by contrast, renders a real dynamic component inside sonner's own
 * `[data-description]` element. So the toast surface, the icon, the title, the
 * close affordance, the swipe and the timer all stay vue-sonner's, and only this
 * one region is ours. That is the whole extent of the fork.
 *
 * What is REUSED, not forked: the buttons are OrielAction, the same component a
 * page or a row renders. Its confirmation dialog, its colour mapping, its
 * disabled and processing states, its new-tab handling, and its Inertia visit
 * are the same code paths, so an undo action that confirms needed no new
 * machinery at all. Only the variant default differs, and the server decides
 * that (Notification::toArray stamps it, as v5 does).
 *
 * The one visual override is `text-current`, and axe found the reason for it: the
 * link treatment paints `text-primary`, which on a solid status toast (a warning
 * surface, say) fails contrast outright. An in-toast action therefore inherits the
 * toast's own foreground and is distinguished by its underline. A second colour on
 * top of an already status-coloured surface is redundant as well as unsafe, so no
 * signal is lost. It rides the existing `class` override (ADR-0012 D4) through the
 * vendored cn() merge; nothing is forked to achieve it.
 *
 * The underline is kept ON rather than left to hover: with the colour flattened to
 * the toast's foreground, an underline that only appears on hover would leave the
 * action indistinguishable from the body text it sits under, and a pointer hover is
 * not an affordance a keyboard or touch reader has.
 */
const props = defineProps<{
    /** The notification's own id, so an action can dismiss its own toast. */
    toastId: string;
    /** The optional body line, which sonner would have rendered here itself. */
    body?: string;
    /** The action nodes, at most two (Notification::MAX_ACTIONS). */
    actions: OrielNode[];
}>();

// Close immediately on dispatch (ADR-0035 N3b). The handler's own flashed
// notification arrives on the visit this dispatch just started, so leaving the
// toast up would stack "Undone" underneath a live "Undo". Dismissal is keyed on
// DISPATCH rather than on the trigger click, which is what lets a confirming
// action keep its dialog: the dialog is a child of this toast, so closing on the
// trigger click would tear the dialog down before it could be answered.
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
