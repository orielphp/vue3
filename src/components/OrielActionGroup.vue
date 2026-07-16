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
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { fireOrielAction, type OrielActionConfirm, type OrielActionProps } from "../composables/orielAction";
import type { OrielNode } from "../protocol";
import { isDev } from "../protocol";
import { surfaceColor } from "../lib/colorVariant";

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

// The confirming action awaiting its dialog. The dialog renders outside the menu
// content, so selecting a confirming item closes the menu and then opens the
// dialog, avoiding a menu-inside-dialog portal clash (ADR-0015 D4). Dialog
// visibility is a separate flag from the captured action so the confirm button's
// own close (which drives open to false) never erases which action to fire
// before the click handler reads it.
const dialogOpen = ref(false);
const activeConfirm = ref<OrielNode | null>(null);

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

function isSection(node: OrielNode): boolean {
    return node.type === "action-group";
}

// A danger item maps to the vendored destructive item variant; every other
// colour renders a plain default item, since the item surface carries no wider
// palette in v1 (ADR-0015 D6).
function itemVariant(node: OrielNode): "default" | "destructive" {
    return actionProps(node).color === "danger" ? "destructive" : "default";
}

// One separator fences a section from its siblings: a separator sits before a
// child when it, or the child before it, is a section, which yields a single
// divider at each boundary without doubling between adjacent sections.
function needsSeparatorBefore(index: number): boolean {
    if (index === 0) {
        return false;
    }

    return isSection(children.value[index]!) || isSection(children.value[index - 1]!);
}

function onSelect(node: OrielNode): void {
    const target = actionProps(node);

    if (target.confirm !== undefined) {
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

const activeConfirmText = computed(() => {
    const confirm = (activeConfirm.value?.props?.confirm ?? {}) as OrielActionConfirm;

    return {
        heading: confirm.heading ?? "Are you sure?",
        description: confirm.description,
        submitLabel: confirm.submitLabel ?? "Confirm",
        cancelLabel: confirm.cancelLabel ?? "Cancel",
    };
});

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
                :class="cn('gap-1', props.class)"
                :disabled="processing"
                :aria-busy="processing || undefined"
            >
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                {{ label }}
            </Button>
            <Button
                v-else
                variant="ghost"
                size="icon"
                :class="cn(props.class)"
                :disabled="processing"
                :aria-busy="processing || undefined"
                :aria-label="openMenuLabel"
            >
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                <EllipsisVertical v-else class="size-4" />
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
            <template v-for="(child, index) in children" :key="index">
                <DropdownMenuSeparator v-if="needsSeparatorBefore(index)" />

                <template v-if="child.type === 'action-group'">
                    <DropdownMenuLabel v-if="child.props?.label">{{ child.props.label }}</DropdownMenuLabel>
                    <DropdownMenuItem
                        v-for="(item, itemIndex) in (child.children ?? [])"
                        :key="itemIndex"
                        :variant="itemVariant(item)"
                        :disabled="Boolean(actionProps(item).disabled)"
                        @select="onSelect(item)"
                    >
                        {{ actionProps(item).label }}
                    </DropdownMenuItem>
                </template>

                <DropdownMenuItem
                    v-else-if="child.type === 'action'"
                    :variant="itemVariant(child)"
                    :disabled="Boolean(actionProps(child).disabled)"
                    @select="onSelect(child)"
                >
                    {{ actionProps(child).label }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>

    <AlertDialog v-model:open="dialogOpen">
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>{{ activeConfirmText.heading }}</AlertDialogTitle>
                <AlertDialogDescription v-if="activeConfirmText.description">
                    {{ activeConfirmText.description }}
                </AlertDialogDescription>
                <AlertDialogDescription v-else class="sr-only">Please confirm this action.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>{{ activeConfirmText.cancelLabel }}</AlertDialogCancel>
                <AlertDialogAction
                    :variant="activeConfirmSurface.variant"
                    :class="activeConfirmSurface.class"
                    @click="confirmActive"
                >
                    {{ activeConfirmText.submitLabel }}
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
</template>
