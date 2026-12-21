<script setup lang="ts">
import { computed, ref } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { fireOrielBulkAction, type OrielActionProps } from "@/composables/orielAction";
import { resolveBulkPrefillUrl, useOrielModals } from "@/composables/orielModals";
import type { SelectionPayload } from "@/composables/orielSelection";
import { triggerSizeClass } from "@/lib/actionTrigger";
import { cn } from "@/lib/utils";
import { surfaceColor, textColorInheritingPrimary } from "@/lib/colorVariant";
import { confirmDialogProps } from "@/lib/confirmDialog";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";
import OrielActionTooltip from "@/components/actions/OrielActionTooltip.vue";
import OrielConfirmDialog from "@/components/OrielConfirmDialog.vue";

// A node that dispatches the current selection, reached by two wire shapes: a `bulk-action` node,
// which the toolbar mounts only once a selection exists, and a plain `action` carrying
// accessesSelectedRecords, which stays visible and disables itself while the selection is empty.
// Either way it reuses the action chrome and hoisted confirmation and fires through
// fireOrielBulkAction with the selection payload.
const props = defineProps<{
    node: OrielNode;
    payload: () => SelectionPayload;
    count: number;
    // A plain selection-carrying action is always mounted, so it needs the empty-selection gate a
    // bulk action gets from not being rendered.
    disabledWhenEmpty?: boolean;
    onCompleted?: () => void;
}>();

const actionProps = computed(() => (props.node.props ?? {}) as OrielActionProps);
const label = computed(() => actionProps.value.label);
// Raw author bag, bound last on both buttons so the author's key wins (see OrielAction.vue).
const extraAttributes = computed(() => actionProps.value.extraAttributes);
const confirm = computed(() => actionProps.value.confirm === true);
const surface = computed(() => surfaceColor(actionProps.value.color, "action"));

const iconOnly = computed(() => actionProps.value.variant === "iconButton");
const icon = computed(() => (actionProps.value.icon === undefined ? null : resolveIcon(actionProps.value.icon)));
const iconAfter = computed(() => actionProps.value.iconPosition === "after" && !iconOnly.value);
const tooltip = computed(() => actionProps.value.tooltip ?? (iconOnly.value ? label.value : undefined));
const triggerSurface = computed(() => (iconOnly.value ? { variant: "ghost" as const, class: textColorInheritingPrimary(actionProps.value.color, "action") } : surface.value));
const buttonClass = computed(() => cn(triggerSurface.value.class, triggerSizeClass(actionProps.value.size, iconOnly.value)));

const confirmProps = computed(() => confirmDialogProps(props.node, { count: props.count }));

// A bulk action with a schema opens a form modal instead of firing; the modal merges the submitted
// fields with the selection payload and interpolates :count.
const hasForm = computed(() => (props.node.children?.length ?? 0) > 0);
const { open } = useOrielModals();

const processing = ref(false);
const confirmOpen = ref(false);

// deselectRecordsAfterCompletion(), read here so both wire shapes honour it through one path.
const deselectAfterCompletion = computed(() => props.node.props?.deselectRecordsAfterCompletion === true);

const disabled = computed(() => processing.value || (props.disabledWhenEmpty === true && props.count === 0));

function notifyCompleted(): void {
    if (deselectAfterCompletion.value) {
        props.onCompleted?.();
    }
}

function fire(): void {
    if (hasForm.value) {
        // A bulk form modal prefills from the selection, so its GET carries the envelope, read at
        // click time so the url describes the selection just acted on. Undefined when the action
        // declared no prefill.
        open(props.node, resolveBulkPrefillUrl(props.node, props.payload()), {
            selection: props.payload,
            count: props.count,
            completed: deselectAfterCompletion.value ? props.onCompleted : undefined,
        });

        return;
    }

    // A halt keeps the confirmation, as v5 keeps the mounted action.
    fireOrielBulkAction(actionProps.value, props.payload(), processing, notifyCompleted, confirm.value ? () => {
        confirmOpen.value = true;
    } : undefined);
}
</script>

<template>
    <AlertDialog v-if="confirm" v-model:open="confirmOpen">
        <OrielActionTooltip :text="tooltip">
            <AlertDialogTrigger as-child>
                <Button :variant="triggerSurface.variant" :class="buttonClass" :disabled="disabled" data-slot="bulk-action" v-bind="extraAttributes">
                    <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                    <component :is="icon" v-else-if="icon && !iconAfter" aria-hidden="true" data-slot="action-icon" />
                    <span v-if="iconOnly" class="sr-only">{{ label }}</span><template v-else>{{ label }}</template>
                    <component :is="icon" v-if="icon && iconAfter && !processing" aria-hidden="true" data-slot="action-icon" />
                </Button>
            </AlertDialogTrigger>
        </OrielActionTooltip>
        <OrielConfirmDialog v-bind="confirmProps" @confirm="fire" />
    </AlertDialog>

    <OrielActionTooltip v-else :text="tooltip">
        <Button
            :variant="triggerSurface.variant"
            :class="buttonClass"
            :disabled="disabled"
            data-slot="bulk-action"
            v-bind="extraAttributes"
            @click="fire"
        >
            <LoaderCircle v-if="processing" class="size-4 animate-spin" />
            <component :is="icon" v-else-if="icon && !iconAfter" aria-hidden="true" data-slot="action-icon" />
            <span v-if="iconOnly" class="sr-only">{{ label }}</span><template v-else>{{ label }}</template>
            <component :is="icon" v-if="icon && iconAfter && !processing" aria-hidden="true" data-slot="action-icon" />
        </Button>
    </OrielActionTooltip>
</template>
