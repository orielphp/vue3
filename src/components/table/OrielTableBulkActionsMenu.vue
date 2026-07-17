<script setup lang="ts">
import { EllipsisVertical, LoaderCircle } from "@lucide/vue";
import { computed, ref } from "vue";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fireOrielBulkAction, type OrielActionModal, type OrielActionProps } from "../../composables/orielAction";
import { surfaceColor } from "../../lib/colorVariant";
import type { OrielNode } from "../../protocol";
import OrielConfirmDialog from "../OrielConfirmDialog.vue";

// The bulk actions collected behind one "Bulk actions" trigger, top-left of the
// toolbar (ADR-0020). It mirrors OrielActionGroup's hoisted-confirm pattern, but
// each item fires through fireOrielBulkAction with the live selection keys, and
// a confirming item interpolates its :count description with the live selection
// count (ADR-0019 D6). The toolbar only mounts it once a selection exists.
const props = defineProps<{
    nodes: OrielNode[];
    keys: string[];
    count: number;
    label: string;
}>();

// Pending lives on the trigger, not on a menu item: the menu closes on select
// so a fired item unmounts, and only the trigger survives to reflect the
// in-flight request (the ADR-0015 D4 pattern the row-action group also uses).
const processing = ref(false);
const dialogOpen = ref(false);
const activeConfirm = ref<OrielNode | null>(null);

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

function itemVariant(node: OrielNode): "default" | "destructive" {
    return actionProps(node).color === "danger" ? "destructive" : "default";
}

function onSelect(node: OrielNode): void {
    const target = actionProps(node);

    // A confirming item closes the menu and then opens the hoisted dialog,
    // avoiding a menu-inside-dialog portal clash (ADR-0015 D4).
    if (target.confirm === true) {
        activeConfirm.value = node;
        dialogOpen.value = true;

        return;
    }

    fireOrielBulkAction(target, props.keys, processing);
}

function confirmActive(): void {
    dialogOpen.value = false;

    if (activeConfirm.value !== null) {
        fireOrielBulkAction(actionProps(activeConfirm.value), props.keys, processing);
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
    <!-- Non-modal so the menu does not aria-hidden the focusable page behind it
    (reka's modal path calls useHideOthers, which fails axe's aria-hidden-focus),
    matching OrielActionGroup. -->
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
        <DropdownMenuContent align="start">
            <DropdownMenuItem
                v-for="(node, index) in props.nodes"
                :key="node.key ?? `bulk-${index}`"
                :variant="itemVariant(node)"
                :disabled="Boolean(actionProps(node).disabled)"
                @select="onSelect(node)"
            >
                {{ actionProps(node).label }}
            </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>

    <AlertDialog v-model:open="dialogOpen">
        <OrielConfirmDialog
            :heading="activeConfirmText.heading"
            :description="activeConfirmDescription"
            :submit-label="activeConfirmText.submitLabel"
            :cancel-label="activeConfirmText.cancelLabel"
            :surface="activeConfirmSurface"
            @confirm="confirmActive"
        />
    </AlertDialog>
</template>
