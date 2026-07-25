<script lang="ts">
// An action resolves through the registry. It opts into its raw node so it can
// reach a modal form's field children (ADR-0018 D2); inheritAttrs is off so
// unknown wire attrs never leak onto the button.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { computed } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { type OrielActionProps, useOrielAction } from "@/composables/orielAction";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import type { OrielNode } from "@/protocol";
import { surfaceColor } from "@/lib/colorVariant";
import OrielConfirmDialog from "./OrielConfirmDialog.vue";

// `class` is an optional override on the trigger button so a host context can
// make the action compact (row actions) through the existing cn() merge,
// without a size wire API (ADR-0012 D4). It never reaches the dialog buttons.
const props = defineProps<{
    node: OrielNode;
    class?: HTMLAttributes["class"];
}>();

// An optional default slot replaces the button's visible content (ADR-0033 L2).
// A cell action shows the CELL's value, not the action's label, exactly as
// Filament v5 does: its renderInLayout wraps the cell's own rendered output in
// the button. The label is then the accessible name, because a cell's text (a
// date, a count) is frequently not a usable name for a control. Everything else
// about the action, its dispatch, its confirmation hoisting, and its modal, is
// the same code path a row action takes; this slot is the only difference.
const slots = defineSlots<{ default?: () => unknown }>();
const hasCustomContent = computed(() => slots.default !== undefined);

const actionProps = computed(() => (props.node.props ?? {}) as OrielActionProps);
const label = computed(() => actionProps.value.label);
const disabled = computed(() => Boolean(actionProps.value.disabled));
// `confirm` is now a bare marker; the chrome lives in `modal` (ADR-0018 D8).
const confirm = computed(() => actionProps.value.confirm === true);
const modal = computed(() => actionProps.value.modal);
// A form modal is an action with field children (its inline schema).
const hasForm = computed(() => (props.node.children?.length ?? 0) > 0);
const surface = computed(() => surfaceColor(actionProps.value.color, "action"));

const { processing, fire } = useOrielAction(actionProps.value);
const { open } = useOrielModals();

// A form modal opens on click; it fetches its prefill only when the action
// declares one (ADR-0018 amendment A2), so a create modal opens instantly with
// no request. Every other action fires its visit.
function onClick(): void {
    if (hasForm.value) {
        open(props.node, resolvePrefillUrl(props.node));

        return;
    }

    fire();
}
</script>

<template>
    <AlertDialog v-if="confirm">
        <AlertDialogTrigger as-child>
            <Button
                :variant="surface.variant"
                :class="cn(surface.class, props.class)"
                :disabled="disabled || processing"
                :aria-label="hasCustomContent ? label : undefined"
            >
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                <slot>{{ label }}</slot>
            </Button>
        </AlertDialogTrigger>
        <OrielConfirmDialog
            :heading="modal?.heading"
            :description="modal?.description"
            :submit-label="modal?.submitLabel"
            :cancel-label="modal?.cancelLabel"
            :surface="surface"
            @confirm="fire"
        />
    </AlertDialog>

    <Button
        v-else
        :variant="surface.variant"
        :class="cn(surface.class, props.class)"
        :disabled="disabled || processing"
        :aria-label="hasCustomContent ? label : undefined"
        @click="onClick"
    >
        <LoaderCircle v-if="processing" class="size-4 animate-spin" />
        {{ label }}
    </Button>
</template>
