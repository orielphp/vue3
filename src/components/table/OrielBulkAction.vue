<script setup lang="ts">
import { computed, ref } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { fireOrielBulkAction, type OrielActionProps } from "@/composables/orielAction";
import { resolveBulkPrefillUrl, useOrielModals } from "@/composables/orielModals";
import type { SelectionPayload } from "@/composables/orielSelection";
import { surfaceColor } from "@/lib/colorVariant";
import type { OrielNode } from "@/protocol";
import OrielConfirmDialog from "@/components/OrielConfirmDialog.vue";

// A node that dispatches the current selection. Two wire shapes reach it: a
// `bulk-action` node (ADR-0019 D5), which the toolbar mounts only once a
// selection exists, and a plain `action` node carrying accessesSelectedRecords
// (ADR-0040 S1), which stays visible and disables itself while the selection is
// empty. Either way it reuses the action chrome and the hoisted confirmation
// dialog and fires through fireOrielBulkAction with the selection payload.
const props = defineProps<{
    node: OrielNode;
    payload: () => SelectionPayload;
    count: number;
    // ADR-0040 S1: a plain selection-carrying action is always mounted, so it
    // needs the empty-selection gate a bulk action gets from not being rendered.
    disabledWhenEmpty?: boolean;
    // ADR-0040 T2: called on the success branch when the node asked for it.
    onCompleted?: () => void;
}>();

const actionProps = computed(() => (props.node.props ?? {}) as OrielActionProps);
const label = computed(() => actionProps.value.label);
const confirm = computed(() => actionProps.value.confirm === true);
const modal = computed(() => actionProps.value.modal);
const surface = computed(() => surfaceColor(actionProps.value.color, "action"));

// The count-aware confirm description (ADR-0019 D6): the :count token is
// interpolated client side with the live selection count, since the server
// cannot see a count that exists only after a client selection.
const description = computed(() => modal.value?.description?.replaceAll(":count", String(props.count)));

// A bulk action carrying a schema (form fields) opens a form modal (ADR-0026)
// instead of firing; the modal merges the submitted form data with the selection
// payload and interpolates :count against the live selection.
const hasForm = computed(() => (props.node.children?.length ?? 0) > 0);
const { open } = useOrielModals();

const processing = ref(false);

// deselectRecordsAfterCompletion() on the node (ADR-0040 T2). Read here rather
// than in the parent so both wire shapes honour it through one path.
const deselectAfterCompletion = computed(() => props.node.props?.deselectRecordsAfterCompletion === true);

const disabled = computed(() => processing.value || (props.disabledWhenEmpty === true && props.count === 0));

function notifyCompleted(): void {
    if (deselectAfterCompletion.value) {
        props.onCompleted?.();
    }
}

function fire(): void {
    if (hasForm.value) {
        // ADR-0050 D1: a bulk form modal prefills from the SELECTION, so its GET
        // carries the envelope. The payload is read at click time rather than
        // held, so the url describes the selection the reader just acted on.
        // Undefined when the action declared no prefill, which is the zero-fetch
        // default (ADR-0018 A2) unchanged.
        open(props.node, resolveBulkPrefillUrl(props.node, props.payload()), {
            selection: props.payload,
            count: props.count,
            completed: deselectAfterCompletion.value ? props.onCompleted : undefined,
        });

        return;
    }

    fireOrielBulkAction(actionProps.value, props.payload(), processing, notifyCompleted);
}
</script>

<template>
    <AlertDialog v-if="confirm">
        <AlertDialogTrigger as-child>
            <Button :variant="surface.variant" :class="surface.class" :disabled="disabled" data-slot="bulk-action">
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                {{ label }}
            </Button>
        </AlertDialogTrigger>
        <OrielConfirmDialog
            :heading="modal?.heading"
            :description="description"
            :submit-label="modal?.submitLabel"
            :cancel-label="modal?.cancelLabel"
            :surface="surface"
            @confirm="fire"
        />
    </AlertDialog>

    <Button
        v-else
        :variant="surface.variant"
        :class="surface.class"
        :disabled="disabled"
        data-slot="bulk-action"
        @click="fire"
    >
        <LoaderCircle v-if="processing" class="size-4 animate-spin" />
        {{ label }}
    </Button>
</template>
