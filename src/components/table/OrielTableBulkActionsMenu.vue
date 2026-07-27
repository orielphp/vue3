<script setup lang="ts">
import { EllipsisVertical, LoaderCircle } from "@lucide/vue";
import { computed, ref } from "vue";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fireOrielBulkAction, type OrielActionModal, type OrielActionProps } from "@/composables/orielAction";
import { useOrielModals } from "@/composables/orielModals";
import type { SelectionPayload } from "@/composables/orielSelection";
import { surfaceColor } from "@/lib/colorVariant";
import type { OrielNode } from "@/protocol";
import OrielConfirmDialog from "@/components/OrielConfirmDialog.vue";

// The bulk actions collected behind one "Bulk actions" trigger, top-left of the
// toolbar (ADR-0020). It mirrors OrielActionGroup: a flat bulk-action node is a
// menu item, and a nested action-group becomes a labelled section fenced by a
// divider (ADR-0015 section mapping). Each item fires through fireOrielBulkAction
// with the live selection keys, and a confirming item interpolates its :count
// description with the live selection count (ADR-0019 D6). The toolbar only
// mounts it once a selection exists.
const props = defineProps<{
    nodes: OrielNode[];
    payload: () => SelectionPayload;
    count: number;
    label: string;
    // ADR-0040 T2: clears the selection after an action that declared
    // deselectRecordsAfterCompletion(), on the success branch only.
    onCompleted?: () => void;
}>();

function completedFor(node: OrielNode): (() => void) | undefined {
    return node.props?.deselectRecordsAfterCompletion === true ? props.onCompleted : undefined;
}

// Pending lives on the trigger, not on a menu item: the menu closes on select
// so a fired item unmounts, and only the trigger survives to reflect the
// in-flight request (the ADR-0015 D4 pattern the row-action group also uses).
const processing = ref(false);
const dialogOpen = ref(false);
const activeConfirm = ref<OrielNode | null>(null);
const { open } = useOrielModals();

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

function itemVariant(node: OrielNode): "default" | "destructive" {
    return actionProps(node).color === "danger" ? "destructive" : "default";
}

function isSection(node: OrielNode): boolean {
    return node.type === "action-group";
}

// One separator fences a section from its siblings: a separator sits before a
// child when it, or the child before it, is a section, which yields a single
// divider at each boundary without doubling between adjacent sections (the
// OrielActionGroup rule).
function needsSeparatorBefore(index: number): boolean {
    if (index === 0) {
        return false;
    }

    return isSection(props.nodes[index]!) || isSection(props.nodes[index - 1]!);
}

function onSelect(node: OrielNode): void {
    const target = actionProps(node);

    // A schema'd bulk action opens a form modal (ADR-0026): the modal merges the
    // submitted fields with the selection payload and interpolates :count.
    if ((node.children?.length ?? 0) > 0) {
        open(node, undefined, { selection: props.payload, count: props.count, completed: completedFor(node) });

        return;
    }

    // A confirming item closes the menu and then opens the hoisted dialog,
    // avoiding a menu-inside-dialog portal clash (ADR-0015 D4).
    if (target.confirm === true) {
        activeConfirm.value = node;
        dialogOpen.value = true;

        return;
    }

    fireOrielBulkAction(target, props.payload(), processing, completedFor(node));
}

function confirmActive(): void {
    dialogOpen.value = false;

    if (activeConfirm.value !== null) {
        fireOrielBulkAction(actionProps(activeConfirm.value), props.payload(), processing, completedFor(activeConfirm.value));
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
        <!-- w-auto lets the menu size to its content (the vendored default locks
        it to the trigger width and clips wider labels); paired with the items'
        whitespace-nowrap this keeps a long label on one line and fully visible. -->
        <DropdownMenuContent align="start" class="w-auto">
            <template v-for="(node, index) in props.nodes" :key="node.key ?? `bulk-${index}`">
                <DropdownMenuSeparator v-if="needsSeparatorBefore(index)" />

                <template v-if="node.type === 'action-group'">
                    <DropdownMenuLabel v-if="node.props?.label">{{ node.props.label }}</DropdownMenuLabel>
                    <DropdownMenuItem
                        v-for="(item, itemIndex) in (node.children ?? [])"
                        :key="itemIndex"
                        class="whitespace-nowrap"
                        :variant="itemVariant(item)"
                        :disabled="Boolean(actionProps(item).disabled)"
                        @select="onSelect(item)"
                    >
                        {{ actionProps(item).label }}
                    </DropdownMenuItem>
                </template>

                <DropdownMenuItem
                    v-else-if="node.type === 'bulk-action'"
                    class="whitespace-nowrap"
                    :variant="itemVariant(node)"
                    :disabled="Boolean(actionProps(node).disabled)"
                    @select="onSelect(node)"
                >
                    {{ actionProps(node).label }}
                </DropdownMenuItem>
            </template>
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
