<script lang="ts">
// A page-level group is resolved through the registry, so it opts into
// receiving its raw wire node: its action children are dropdown menu items, not
// rendered components, so the group reads the child subtree itself rather than
// taking a rendered default slot. inheritAttrs is off so unknown wire attrs
// never leak onto the trigger.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { computed, onMounted, ref } from "vue";
import { EllipsisVertical, LoaderCircle } from "@lucide/vue";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import OrielMenuItems from "@/components/actions/OrielMenuItems.vue";
import { cn } from "@/lib/utils";
import { fireOrielAction, type OrielActionModal, type OrielActionProps } from "@/composables/orielAction";
import { useOrielModals } from "@/composables/orielModals";
import type { OrielNode } from "@/protocol";
import { isDev } from "@/protocol";
import { surfaceColor } from "@/lib/colorVariant";
import OrielConfirmDialog from "./OrielConfirmDialog.vue";

// `class` is an optional override on the trigger button, so a table can make the
// row-action trigger compact through the existing cn() merge (ADR-0012 D4). It
// never reaches the menu items or the dialog.
const props = defineProps<{
    node: OrielNode;
    class?: HTMLAttributes["class"];
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);

// A visible text trigger when the author set a label, otherwise the default
// ghost ellipsis icon button whose accessible name is the localized openMenu
// chrome string (ADR-0014), with an English tolerance fallback.
const label = computed(() => props.node.props?.label as string | undefined);
const openMenuLabel = computed(() => {
    const translations = props.node.props?.translations as Record<string, string> | undefined;

    return translations?.openMenu ?? "Open menu";
});

// Pending lives on the group, not on a menu item: the menu closes on select, so
// a fired item unmounts, and only the group survives to reflect the in-flight
// request on its trigger (ADR-0015 D4).
const processing = ref(false);

// ADR-0082's dropdown geometry. Each lever resolves to a prop the vendored
// panel already takes, except the two the ADR-0063 precedent governs: the
// panel's width and its height ceiling are CSS CUSTOM PROPERTIES, which a
// plain class does not beat, so those two ship as bounded literal classes the
// tailwind-merge can win with. That is the same device ADR-0063 shipped after
// its own visual pass found a picker menu unusable at the trigger's width.
const DROPDOWN_WIDTHS: Record<string, string> = {
    xs: "w-screen max-w-xs",
    sm: "w-screen max-w-sm",
    md: "w-screen max-w-md",
    lg: "w-screen max-w-lg",
    xl: "w-screen max-w-xl",
    "2xl": "w-screen max-w-2xl",
    "3xl": "w-screen max-w-3xl",
    "4xl": "w-screen max-w-4xl",
    "5xl": "w-screen max-w-5xl",
    "6xl": "w-screen max-w-6xl",
    "7xl": "w-screen max-w-7xl",
    screen: "w-screen max-w-[calc(100vw-2rem)]",
};

const groupProps = computed(() => (props.node.props ?? {}) as Record<string, unknown>);

const dropdownSide = computed(() => {
    const side = groupProps.value.dropdownSide;

    return typeof side === "string" ? (side as "top" | "right" | "bottom" | "left") : undefined;
});

// The vendored default is `end`, which every group shipped before this drew,
// so an unset alignment keeps it rather than falling back to reka's own start.
const dropdownAlign = computed(() => {
    const align = groupProps.value.dropdownAlign;

    return typeof align === "string" ? (align as "start" | "center" | "end") : "end";
});

const dropdownOffset = computed(() => {
    const offset = groupProps.value.dropdownOffset;

    return typeof offset === "number" ? offset : undefined;
});

// avoidCollisions is reka's own name for what v5 spells as a placement value.
// It is ON by default in reka, so the flag only ever turns it back on after an
// author pinned a side; leaving it true unconditionally would make a declared
// side a suggestion, which is the opposite of declaring one.
const avoidCollisions = computed(() => groupProps.value.dropdownAutoPlacement === true || dropdownSide.value === undefined);

const dropdownWidthClass = computed(() => {
    const width = groupProps.value.dropdownWidth;

    if (typeof width !== "string") {
        return "w-auto";
    }

    const resolved = DROPDOWN_WIDTHS[width];

    if (resolved === undefined) {
        if (isDev()) {
            console.warn(`[oriel] Unsupported dropdown width "${width}"; sizing the menu to its content.`);
        }

        return "w-auto";
    }

    return resolved;
});

// A verbatim CSS length, so it rides an inline style rather than a class: the
// value is the author's and Tailwind cannot generate a class for an arbitrary
// one at runtime. It overrides the vendored available-height cap, which is what
// a ceiling tighter than the viewport means.
const dropdownStyle = computed(() => {
    const height = groupProps.value.dropdownMaxHeight;

    return typeof height === "string" && height !== "" ? { maxHeight: height } : undefined;
});

const tooltip = computed(() => {
    const value = groupProps.value.tooltip;

    return typeof value === "string" && value !== "" ? value : undefined;
});

// buttonGroup() joins the trigger to the control beside it: the shared edge
// loses its rounding and its own margin, so the pair reads as one segmented
// control rather than two buttons that happen to touch.
const buttonGroupClass = computed(() => (groupProps.value.buttonGroup === true ? "-ms-px rounded-s-none" : ""));

// The confirming action awaiting its dialog. The dialog renders outside the menu
// content, so selecting a confirming item closes the menu and then opens the
// dialog, avoiding a menu-inside-dialog portal clash (ADR-0015 D4). Dialog
// visibility is a separate flag from the captured action so the confirm button's
// own close (which drives open to false) never erases which action to fire
// before the click handler reads it.
const dialogOpen = ref(false);
const activeConfirm = ref<OrielNode | null>(null);

const { open: openModal } = useOrielModals();

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

// The item-level readings (destructive variant, submenu nesting, the flattened
// block's separators) moved to OrielMenuItems in ADR-0050 D3, where the
// row-action group and the bulk-actions menu now share one copy of them.

function onSelect(node: OrielNode): void {
    const target = actionProps(node);

    // A form modal item opens the host modal, seeded from its own route
    // (ADR-0018 D2). The menu closes on select, so the modal opens cleanly
    // outside its portal, the same hoisting the confirm dialog relies on.
    if ((node.children?.length ?? 0) > 0) {
        openModal(node, target.action);

        return;
    }

    if (target.confirm === true) {
        activeConfirm.value = node;
        dialogOpen.value = true;

        return;
    }

    fireOrielAction(target, processing);
}

function confirmActive(): void {
    dialogOpen.value = false;

    if (activeConfirm.value !== null) {
        fireOrielAction(actionProps(activeConfirm.value), processing);
    }
}

// The active action's modal chrome, passed raw to OrielConfirmDialog, which
// owns the English default strings (ADR-0018 D8).
const activeConfirmText = computed(() => (activeConfirm.value?.props?.modal ?? {}) as OrielActionModal);

const activeConfirmSurface = computed(() =>
    surfaceColor(activeConfirm.value ? actionProps(activeConfirm.value).color : undefined, "action"),
);

// Unknown child types are skipped per the ADR-0002 tolerant runtime; warn once
// in development so an author notices a type the menu cannot render.
onMounted(() => {
    if (!isDev()) {
        return;
    }

    for (const child of children.value) {
        if (child.type !== "action" && child.type !== "action-group") {
            console.warn(`[oriel] Ignoring an unsupported action group child type "${child.type}".`);
        }
    }
});
</script>

<template>
    <!-- Non-modal so the menu does not aria-hidden the focusable page behind
    it (reka's modal path calls useHideOthers, which fails axe's
    aria-hidden-focus). DismissableLayer still handles Escape and outside click,
    so dismissal is unchanged. -->
    <DropdownMenu :modal="false">
        <DropdownMenuTrigger as-child>
            <Button
                v-if="label"
                variant="ghost"
                :class="cn('gap-1', buttonGroupClass, props.class)"
                :disabled="processing"
                :aria-busy="processing || undefined"
                :title="tooltip"
            >
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                {{ label }}
            </Button>
            <Button
                v-else
                variant="ghost"
                size="icon"
                :class="cn(buttonGroupClass, props.class)"
                :disabled="processing"
                :aria-busy="processing || undefined"
                :aria-label="openMenuLabel"
                :title="tooltip"
            >
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                <EllipsisVertical v-else class="size-4" />
            </Button>
        </DropdownMenuTrigger>
        <!-- w-auto lets the menu size to its content (the vendored default locks
        it to the trigger width and clips wider labels); paired with the items'
        whitespace-nowrap this keeps a long label on one line and fully visible. -->
        <DropdownMenuContent
            :side="dropdownSide"
            :align="dropdownAlign"
            :side-offset="dropdownOffset"
            :avoid-collisions="avoidCollisions"
            :class="dropdownWidthClass"
            :style="dropdownStyle"
        >
            <OrielMenuItems :nodes="children" leaf-type="action" @select="onSelect" />
        </DropdownMenuContent>
    </DropdownMenu>

    <AlertDialog v-model:open="dialogOpen">
        <OrielConfirmDialog
            :heading="activeConfirmText.heading"
            :description="activeConfirmText.description"
            :submit-label="activeConfirmText.submitLabel"
            :cancel-label="activeConfirmText.cancelLabel"
            :hide-cancel-action="activeConfirmText.cancelAction === false"
            :surface="activeConfirmSurface"
            @confirm="confirmActive"
        />
    </AlertDialog>
</template>
