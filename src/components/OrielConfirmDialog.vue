<script setup lang="ts">
import { computed } from "vue";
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
import type { OrielNode } from "@/protocol";
import OrielNodeRenderer from "./OrielNodeRenderer";

// The shared confirm dialog content, mounted inside each adapter's AlertDialog shell
// (OrielAction's uncontrolled trigger, OrielActionGroup's controlled open). It owns the four
// English defaults, and the confirm button binds the resolved surface. The parent listens for
// `confirm`.
const props = defineProps<{
    heading?: string;
    description?: string;
    submitLabel?: string;
    cancelLabel?: string;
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
     * confirmation as for any modal (`action-modal.blade.php:65-79`, footer actions at `:16`).
     */
    slots?: OrielNode["slots"];
}>();

const content = computed<OrielNode[]>(() => props.slots?.["modal-content"] ?? []);
const contentFooter = computed<OrielNode[]>(() => props.slots?.["modal-content-footer"] ?? []);
const footerActions = computed<OrielNode[]>(() => props.slots?.["modal-footer-actions"] ?? []);

const emit = defineEmits<{ confirm: [] }>();
</script>

<template>
    <AlertDialogContent>
        <AlertDialogHeader>
            <AlertDialogTitle>{{ props.heading ?? "Are you sure?" }}</AlertDialogTitle>
            <AlertDialogDescription v-if="props.description">{{ props.description }}</AlertDialogDescription>
            <AlertDialogDescription v-else class="sr-only">Please confirm this action.</AlertDialogDescription>
        </AlertDialogHeader>
        <!-- Content, then content footer, v5's order, each an ordinary node list through the registry. -->
        <div v-if="content.length > 0" class="flex flex-col gap-4" data-slot="modal-content">
            <OrielNodeRenderer v-for="(contentNode, index) in content" :key="contentNode.key ?? index" :node="contentNode" />
        </div>
        <div v-if="contentFooter.length > 0" class="flex flex-col gap-4" data-slot="modal-content-footer">
            <OrielNodeRenderer v-for="(footerNode, index) in contentFooter" :key="footerNode.key ?? index" :node="footerNode" />
        </div>
        <AlertDialogFooter>
            <!-- Footer actions before the decline, as a modal draws its extras beside its submit. -->
            <OrielNodeRenderer v-for="(actionNode, index) in footerActions" :key="actionNode.key ?? index" :node="actionNode" />
            <AlertDialogCancel v-if="!props.hideCancelAction">{{ props.cancelLabel ?? "Cancel" }}</AlertDialogCancel>
            <AlertDialogAction :variant="props.surface.variant" :class="props.surface.class" @click="emit('confirm')">
                {{ props.submitLabel ?? "Confirm" }}
            </AlertDialogAction>
        </AlertDialogFooter>
    </AlertDialogContent>
</template>
