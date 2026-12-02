<script lang="ts">
// A page-level group opts into its raw wire node: its action children are dropdown menu items, so
// the group reads the child subtree itself rather than a rendered default slot. inheritAttrs is
// off so unknown wire attrs never leak onto the trigger.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { computed, inject, onMounted, ref } from "vue";
import { EllipsisVertical, LoaderCircle } from "@lucide/vue";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import OrielActionButtonGroup from "@/components/actions/OrielActionButtonGroup.vue";
import OrielActionTooltip from "@/components/actions/OrielActionTooltip.vue";
import OrielMenuItems from "@/components/actions/OrielMenuItems.vue";
import { cn } from "@/lib/utils";
import { fireOrielAction, type OrielActionModal, type OrielActionProps, stateCall } from "@/composables/orielAction";
import { orielFormKey, orielFormSaveKey } from "@/composables/orielForm";
import { orielItemActionKey } from "@/composables/orielItemAction";
import { orielFieldOwnerKey } from "@/composables/orielFieldOwner";
import { opensModal, resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { useFocusReturn } from "@/composables/orielFocusReturn";
import { useOrielHotkeysFor } from "@/composables/orielHotkeys";
import { useOrielMount } from "@/composables/orielMount";
import { orielParentKey } from "@/composables/orielParents";
import type { OrielNode } from "@/protocol";
import { isDev } from "@/protocol";
import { triggerSizeClass } from "@/lib/actionTrigger";
import { surfaceColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import { confirmationSlots, type RowActionNode } from "@/lib/rowActions";
import OrielConfirmDialog from "./OrielConfirmDialog.vue";

// `class` overrides the trigger button, so a table can make the row-action trigger compact through
// cn(). It never reaches the menu items or the dialog.
const props = defineProps<{
    node: OrielNode;
    class?: HTMLAttributes["class"];
    /** A button group's per-child class, in place of `class`, which has no trigger to land on. */
    itemClass?: (child: OrielNode) => string;
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);

// A text trigger when the author set a label, otherwise a ghost icon button named by the localized
// openMenu string, with an English fallback.
const label = computed(() => props.node.props?.label as string | undefined);
const openMenuLabel = computed(() => {
    const translations = props.node.props?.translations as Record<string, string> | undefined;

    return translations?.openMenu ?? "Open menu";
});

// Pending lives on the group, not a menu item: the menu closes on select, so a fired item unmounts
// and only the group survives to show the in-flight request on its trigger.
const processing = ref(false);

// Dropdown geometry. Each lever resolves to a prop the vendored panel takes, except width and
// height ceiling: those are CSS custom properties a plain class does not beat, so they ship as
// bounded literal classes tailwind-merge can win with.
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

// The author's raw bag for the trigger button, bound after the renderer's own attributes so the
// author's key wins. inheritAttrs is off, so this is the only way a key reaches the button.
const triggerAttributes = computed(() => groupProps.value.extraAttributes as Record<string, unknown> | undefined);

const dropdownSide = computed(() => {
    const side = groupProps.value.dropdownSide;

    return typeof side === "string" ? (side as "top" | "right" | "bottom" | "left") : undefined;
});

// The server drops `center` from the wire, so a bare side means centred (v5's x-float `top`). With
// no side either, the vendored `end` stays rather than reka's start.
const dropdownAlign = computed(() => {
    const align = groupProps.value.dropdownAlign;

    if (typeof align === "string") {
        return align as "start" | "center" | "end";
    }

    return dropdownSide.value === undefined ? "end" : "center";
});

const dropdownOffset = computed(() => {
    const offset = groupProps.value.dropdownOffset;

    return typeof offset === "number" ? offset : undefined;
});

// avoidCollisions is reka's name for what v5 spells as a placement value. It is on by default, so
// the flag only turns it back on after an author pinned a side; always true would make a declared
// side a suggestion.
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

// A verbatim CSS length, so an inline style rather than a class: Tailwind cannot generate a class
// for an arbitrary runtime value. It overrides the vendored available-height cap.
const dropdownStyle = computed(() => {
    const height = groupProps.value.dropdownMaxHeight;

    return typeof height === "string" && height !== "" ? { maxHeight: height } : undefined;
});

// The trigger is an icon alone without a label, or with iconButton(); its icon() replaces the
// ellipsis, and the label, when there is one, stays its accessible name and default tooltip.
const iconOnly = computed(() => label.value === undefined || groupProps.value.variant === "iconButton");
const icon = computed(() => (typeof groupProps.value.icon === "string" ? resolveIcon(groupProps.value.icon) : null));
const iconAfter = computed(() => groupProps.value.iconPosition === "after");
const triggerSize = computed(() => triggerSizeClass(groupProps.value.size, iconOnly.value));

const tooltip = computed(() => {
    const value = groupProps.value.tooltip;

    if (typeof value === "string" && value !== "") {
        return value;
    }

    return iconOnly.value ? label.value : undefined;
});

const buttonGroup = computed(() => groupProps.value.buttonGroup === true);

// The confirming action awaiting its dialog. The dialog renders outside the menu content, so
// selecting a confirming item closes the menu and then opens the dialog, avoiding a
// menu-inside-dialog portal clash. Visibility is a separate flag from the captured action, so the
// confirm button's own close never erases which action to fire before the click handler reads it.
const dialogOpen = ref(false);
const activeConfirm = ref<OrielNode | null>(null);
// The dialog has no trigger of its own, so reka has nothing to return focus to once it closes; the
// group's trigger is where the reader was.
const trigger = ref<{ $el?: HTMLElement } | null>(null);
// An item carrying savesForm commits the form around the group, as a button does, with no visit of
// its own. A save shows on the trigger but never disables it, so it never takes focus and the
// focus return waits on the group's own visits alone: waiting on the form's saves too let any later
// autosave pull focus onto the trigger.
const formSave = inject(orielFormSaveKey, undefined);
const busy = computed(() => processing.value || (formSave?.saving.value ?? false));
const { returnFocus, afterDispatch } = useFocusReturn(() => trigger.value?.$el, processing);

const form = inject(orielFormKey, undefined);
const item = inject(orielItemActionKey, undefined);
const field = inject(orielFieldOwnerKey, undefined);

function act(target: OrielActionProps, onHalted?: () => void): void {
    if (target.savesForm === true && formSave !== undefined) {
        formSave.save();

        return;
    }

    // A state writing item is the form's round trip, as its button is (ADR-0159, ADR-0160).
    if (target.writesState !== undefined) {
        if (item !== undefined) {
            item.fire(target, processing);
        } else {
            // The field whose slot holds this group names the call, as for a button (orielAction.ts).
            const owner = field?.owner();

            form?.callAction?.(target.writesState, owner !== undefined && owner.form === form ? { field: owner.name } : undefined);
        }

        return;
    }

    fireOrielAction(target, processing, parent, onHalted, stateCall(target, form));
}

const { open: openModal } = useOrielModals();
const mount = useOrielMount();
// The modal this group is drawn inside, carried by what its items fire or open.
const parent = inject(orielParentKey, undefined);

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

// Item-level readings (destructive variant, submenu nesting, separators) live in OrielMenuItems,
// shared with the bulk-actions menu.

function onSelect(node: OrielNode): void {
    const target = actionProps(node);

    // One whose page judges its parent first opens only on that answer.
    const mounts = node.props?.opensAfterMount === true;

    if (target.confirm === true) {
        const confirmItem = (answer?: OrielNode): void => {
            activeConfirmAnswer.value = answer;
            activeConfirm.value = node;
            dialogOpen.value = true;
        };

        if (mounts) {
            mount(node, processing, confirmItem);
        } else {
            confirmItem();
        }

        return;
    }

    // A modal item opens the host modal, fetching a prefill only when it declares one, as a button
    // does. The menu closes on select, so the modal opens outside its portal, the hoisting the
    // confirm dialog relies on.
    if (opensModal(node) && mounts) {
        mount(node, processing, (answer) => openModal(node, undefined, undefined, undefined, parent, answer));

        return;
    }

    if (opensModal(node)) {
        openModal(node, resolvePrefillUrl(node), undefined, undefined, parent);

        return;
    }

    act(target);
}

// Every item's key binding, submenus included, answers as selecting that item would, whether the
// menu is open or not: v5's grouped action binds its own list item, which stays in the DOM while
// the menu is closed. A disabled item, or the group while its visit is in flight or its
// confirmation is open, answers nothing, so a second binding cannot swap the item being confirmed.
function leaves(nodes: OrielNode[]): OrielNode[] {
    return nodes.flatMap((node) => (node.type === "action-group" ? leaves(node.children ?? []) : node.type === "action" ? [node] : []));
}

// A button group's actions are buttons that bind their own keys.
useOrielHotkeysFor(
    () => (buttonGroup.value ? [] : leaves(children.value)),
    (node) => actionProps(node).keyBindings,
    (node) => onSelect(node),
    (node) => processing.value || dialogOpen.value || actionProps(node).disabled === true,
    () => trigger.value?.$el,
);

function confirmActive(): void {
    dialogOpen.value = false;

    const confirming = activeConfirm.value;

    if (confirming !== null) {
        afterDispatch();
        // A halt keeps the confirmation, as v5 keeps the mounted action.
        act(actionProps(confirming), () => {
            activeConfirm.value = confirming;
            dialogOpen.value = true;
        });
    }
}

// The active action's modal chrome, passed raw to OrielConfirmDialog, which owns the English
// defaults.
const activeConfirmAnswer = ref<OrielNode | undefined>(undefined);
const activeConfirmSlots = computed(() => (activeConfirm.value === null ? undefined : confirmationSlots(activeConfirm.value as RowActionNode, activeConfirmAnswer.value as RowActionNode | undefined)));

const activeConfirmText = computed(() => (activeConfirm.value?.props?.modal ?? {}) as OrielActionModal);

const activeConfirmSurface = computed(() =>
    surfaceColor(activeConfirm.value ? actionProps(activeConfirm.value).color : undefined, "action"),
);

// Unknown child types are skipped by the tolerant runtime; warn once in development so an author
// notices a type the menu cannot render.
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
    <OrielActionButtonGroup v-if="buttonGroup" :node="props.node" :item-class="itemClass" />
    <!--
      Non-modal so the menu does not aria-hide the focusable page behind it (reka's modal path
      calls useHideOthers, which fails axe's aria-hidden-focus). DismissableLayer still handles
      Escape and outside click.
    -->
    <DropdownMenu v-else :modal="false">
        <DropdownMenuTrigger as-child>
            <OrielActionTooltip :text="tooltip">
                <Button
                    v-if="!iconOnly"
                    ref="trigger"
                    variant="ghost"
                    :class="cn('gap-1', props.class, triggerSize)"
                    :disabled="processing"
                    :aria-busy="busy || undefined"
                    v-bind="triggerAttributes"
                    type="button"
                >
                    <LoaderCircle v-if="busy" class="size-4 animate-spin" />
                    <component :is="icon" v-else-if="icon && !iconAfter" aria-hidden="true" data-slot="action-icon" />
                    {{ label }}
                    <component :is="icon" v-if="icon && iconAfter && !busy" aria-hidden="true" data-slot="action-icon" />
                </Button>
                <Button
                    v-else
                    ref="trigger"
                    variant="ghost"
                    size="icon"
                    :class="cn(props.class, triggerSize)"
                    :disabled="processing"
                    :aria-busy="busy || undefined"
                    :aria-label="label ?? openMenuLabel"
                    v-bind="triggerAttributes"
                    type="button"
                >
                    <LoaderCircle v-if="busy" class="size-4 animate-spin" />
                    <component :is="icon ?? EllipsisVertical" v-else aria-hidden="true" data-slot="action-icon" />
                </Button>
            </OrielActionTooltip>
        </DropdownMenuTrigger>
        <!--
          w-auto sizes the menu to its content (the vendored default locks it to the trigger width
          and clips wider labels); with the items' whitespace-nowrap a long label stays on one
          line.
        -->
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
            :icon="activeConfirmText.icon"
            :icon-color="activeConfirmText.iconColor ?? (activeConfirm ? actionProps(activeConfirm).color : undefined)"
            :submit-label="activeConfirmText.submitLabel"
            :cancel-label="activeConfirmText.cancelLabel"
            :hide-cancel-action="activeConfirmText.cancelAction === false"
            :surface="activeConfirmSurface"
            :slots="activeConfirmSlots"
            :node="activeConfirm ?? undefined"
            @confirm="confirmActive"
            @close-auto-focus="returnFocus"
        />
    </AlertDialog>
</template>
