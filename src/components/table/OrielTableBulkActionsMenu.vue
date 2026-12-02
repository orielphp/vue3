<script setup lang="ts">
import { EllipsisVertical, LoaderCircle } from "@lucide/vue";
import { computed, ref } from "vue";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import OrielMenuItems from "@/components/actions/OrielMenuItems.vue";
import { fireOrielBulkAction, type OrielActionModal, type OrielActionProps } from "@/composables/orielAction";
import { resolveBulkPrefillUrl, useOrielModals } from "@/composables/orielModals";
import type { SelectionPayload } from "@/composables/orielSelection";
import { surfaceColor } from "@/lib/colorVariant";
import type { OrielNode } from "@/protocol";
import OrielConfirmDialog from "@/components/OrielConfirmDialog.vue";

// The bulk actions behind one "Bulk actions" trigger at the toolbar's top left. The node tree is
// read by the shared OrielMenuItems, so a flat bulk-action is a menu item and a nested
// action-group a submenu at any depth, as in a row-action group. Each item fires through
// fireOrielBulkAction with the live selection keys, and a confirming item interpolates :count. The
// toolbar mounts it only once a selection exists.
const props = defineProps<{
    nodes: OrielNode[];
    payload: () => SelectionPayload;
    count: number;
    label: string;
    // Clears the selection after an action that declared deselectRecordsAfterCompletion(), on the
    // success branch only.
    onCompleted?: () => void;
}>();

function completedFor(node: OrielNode): (() => void) | undefined {
    return node.props?.deselectRecordsAfterCompletion === true ? props.onCompleted : undefined;
}

// Pending lives on the trigger, not a menu item: the menu closes on select, so only the trigger
// survives to show the in-flight request, as in the row-action group.
const processing = ref(false);
const dialogOpen = ref(false);
const activeConfirm = ref<OrielNode | null>(null);
const { open } = useOrielModals();

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

function onSelect(node: OrielNode): void {
    const target = actionProps(node);

    // A schema'd bulk action opens a form modal that merges the submitted fields with the
    // selection payload, interpolates :count, and prefills from the selection when asked, through
    // the same url helper the standalone bulk button uses.
    if ((node.children?.length ?? 0) > 0) {
        open(node, resolveBulkPrefillUrl(node, props.payload()), {
            selection: props.payload,
            count: props.count,
            completed: completedFor(node),
        });

        return;
    }

    // A confirming item closes the menu and then opens the hoisted dialog, avoiding a
    // menu-inside-dialog portal clash.
    if (target.confirm === true) {
        activeConfirm.value = node;
        dialogOpen.value = true;

        return;
    }

    fireOrielBulkAction(target, props.payload(), processing, completedFor(node));
}

function confirmActive(): void {
    dialogOpen.value = false;

    const confirming = activeConfirm.value;

    if (confirming !== null) {
        // A halt keeps the confirmation, as v5 keeps the mounted action.
        fireOrielBulkAction(actionProps(confirming), props.payload(), processing, completedFor(confirming), () => {
            activeConfirm.value = confirming;
            dialogOpen.value = true;
        });
    }
}

const activeConfirmText = computed(() => (activeConfirm.value?.props?.modal ?? {}) as OrielActionModal);
const activeConfirmDescription = computed(() =>
    activeConfirmText.value.description?.replaceAll(":count", String(props.count)),
);
const activeConfirmSurface = computed(() =>
    surfaceColor(activeConfirm.value ? actionProps(activeConfirm.value).color : undefined, "action"),
);
</script>

<template>
    <!--
      Non-modal so the menu does not aria-hide the focusable page behind it (reka's modal path
      calls useHideOthers, which fails axe's aria-hidden-focus), as in OrielActionGroup.
    -->
    <DropdownMenu :modal="false">
        <DropdownMenuTrigger as-child>
            <Button
                variant="outline"
                size="sm"
                class="gap-1"
                data-slot="table-bulk-actions"
                :disabled="processing"
                :aria-busy="processing || undefined"
            >
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                <EllipsisVertical v-else class="size-4" />
                {{ props.label }}
            </Button>
        </DropdownMenuTrigger>
        <!--
          w-auto sizes the menu to its content (the vendored default locks it to the trigger width
          and clips wider labels); with the items' whitespace-nowrap a long label stays on one
          line.
        -->
        <DropdownMenuContent align="start" class="w-auto">
            <OrielMenuItems :nodes="props.nodes" leaf-type="bulk-action" @select="onSelect" />
        </DropdownMenuContent>
    </DropdownMenu>

    <AlertDialog v-model:open="dialogOpen">
        <OrielConfirmDialog
            :heading="activeConfirmText.heading"
            :description="activeConfirmDescription"
            :icon="activeConfirmText.icon"
            :icon-color="activeConfirmText.iconColor ?? (activeConfirm ? actionProps(activeConfirm).color : undefined)"
            :submit-label="activeConfirmText.submitLabel"
            :cancel-label="activeConfirmText.cancelLabel"
            :surface="activeConfirmSurface"
            :slots="activeConfirm?.slots"
            :node="activeConfirm ?? undefined"
            @confirm="confirmActive"
        />
    </AlertDialog>
</template>
