<script setup lang="ts">
import { computed, inject, markRaw, onBeforeUnmount, provide, watch } from "vue";
import { injectDialogRootContext } from "reka-ui";
import { orielRegionNameKey } from "@/composables/orielPage";
import { type OrielParentLink, orielParentKey, registerOpenLink } from "@/composables/orielParents";
import {
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { SurfaceColor } from "@/lib/colorVariant";
import { confirmationWidthClass, DIALOG_SCROLL } from "@/lib/modalWidth";
import type { OrielNode } from "@/protocol";
import OrielModalIcon from "./OrielModalIcon.vue";
import OrielNodeRenderer from "./OrielNodeRenderer";

// The shared confirm dialog content, mounted inside each adapter's AlertDialog shell
// (OrielAction's uncontrolled trigger, OrielActionGroup's controlled open). It owns the four
// English defaults, and the confirm button binds the resolved surface. The parent listens for
// `confirm`.
const props = defineProps<{
    heading?: string;
    description?: string;
    /** modalIcon() and its colour, already defaulted to the action's colour by the caller. */
    icon?: string;
    iconColor?: string;
    submitLabel?: string;
    cancelLabel?: string;
    /** modalWidth(), read from the confirming node when not passed (v5: md by default). */
    width?: string;
    /**
     * modalCancelAction(false) removes the decline control. Escape and the backdrop still dismiss,
     * so only the visible way to say no goes.
     *
     * Spelled as the suppression because Vue gives an unpassed boolean prop `false`, so a presence
     * flag would remove the control from every confirmation.
     */
    hideCancelAction?: boolean;
    surface: SurfaceColor;
    /**
     * The confirmation's content, content footer and footer actions, which v5's modal draws for a
     * confirmation as for any modal.
     */
    slots?: OrielNode["slots"];
    /** The confirming action, whose modal an action drawn in the content or footer sits in. */
    node?: OrielNode;
}>();

// This confirmation as a parent, as a modal is one: what its content and footer draw carries it
// in their chain, its key and its sealed arguments, with no form of its own to read or fill.
const parent = inject(orielParentKey, undefined);
const region = inject(orielRegionNameKey, undefined) ?? parent?.region;
const root = injectDialogRootContext(null);
// Read as a getter, since a group's one dialog confirms whichever item was chosen.
const link: OrielParentLink = markRaw({
    get key() {
        return props.node?.key;
    },
    state: () => ({}),
    setErrors: () => {},
    clearErrors: () => {},
    fill: () => {},
    isOpen: () => root?.open.value === true,
    parent,
    region,
    get arguments() {
        return typeof props.node?.props?.arguments === "string" ? props.node.props.arguments : undefined;
    },
});

provide(orielParentKey, link);

const widthClass = computed(() => {
    const modal = props.node?.props?.modal as { width?: unknown } | undefined;

    return confirmationWidthClass(props.width ?? (typeof modal?.width === "string" ? modal.width : undefined));
});

// Open while the dialog is, as a modal's link is while the modal is mounted, so a fill effect
// naming it finds it; a confirmation has no fields to fill.
let unregister: (() => void) | undefined;

watch(
    () => root?.open.value === true,
    (open) => {
        unregister?.();
        unregister = open ? registerOpenLink(link) : undefined;
    },
    { immediate: true },
);

onBeforeUnmount(() => unregister?.());

const content = computed<OrielNode[]>(() => props.slots?.["modal-content"] ?? []);
const contentFooter = computed<OrielNode[]>(() => props.slots?.["modal-content-footer"] ?? []);
const footerActions = computed<OrielNode[]>(() => props.slots?.["modal-footer-actions"] ?? []);

const emit = defineEmits<{ confirm: [] }>();
</script>

<template>
    <AlertDialogContent :class="[widthClass, DIALOG_SCROLL]">
        <AlertDialogHeader class="sm:group-data-[size=default]/alert-dialog-content:text-start">
            <OrielModalIcon v-if="props.icon" :icon="props.icon" :color="props.iconColor" />
            <AlertDialogTitle>{{ props.heading ?? "Are you sure?" }}</AlertDialogTitle>
            <AlertDialogDescription v-if="props.description">{{ props.description }}</AlertDialogDescription>
            <AlertDialogDescription v-else class="sr-only">Please confirm this action.</AlertDialogDescription>
        </AlertDialogHeader>
        <!--
          Content, then content footer, v5's order, each an ordinary node list through the
          registry.
        -->
        <div v-if="content.length > 0" class="flex flex-col gap-4" data-slot="modal-content">
            <OrielNodeRenderer v-for="(contentNode, index) in content" :key="contentNode.key ?? index" :node="contentNode" />
        </div>
        <div v-if="contentFooter.length > 0" class="flex flex-col gap-4" data-slot="modal-content-footer">
            <OrielNodeRenderer v-for="(footerNode, index) in contentFooter" :key="footerNode.key ?? index" :node="footerNode" />
        </div>
        <AlertDialogFooter>
            <!--
              Footer actions before the decline, as a modal draws its extras beside its submit.
            -->
            <OrielNodeRenderer v-for="(actionNode, index) in footerActions" :key="actionNode.key ?? index" :node="actionNode" />
            <AlertDialogCancel v-if="!props.hideCancelAction">{{ props.cancelLabel ?? "Cancel" }}</AlertDialogCancel>
            <AlertDialogAction :variant="props.surface.variant" :class="props.surface.class" @click="emit('confirm')">
                {{ props.submitLabel ?? "Confirm" }}
            </AlertDialogAction>
        </AlertDialogFooter>
    </AlertDialogContent>
</template>
