<script setup lang="ts">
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
}>();

const emit = defineEmits<{ confirm: [] }>();
</script>

<template>
    <AlertDialogContent>
        <AlertDialogHeader>
            <AlertDialogTitle>{{ props.heading ?? "Are you sure?" }}</AlertDialogTitle>
            <AlertDialogDescription v-if="props.description">{{ props.description }}</AlertDialogDescription>
            <AlertDialogDescription v-else class="sr-only">Please confirm this action.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
            <AlertDialogCancel v-if="!props.hideCancelAction">{{ props.cancelLabel ?? "Cancel" }}</AlertDialogCancel>
            <AlertDialogAction :variant="props.surface.variant" :class="props.surface.class" @click="emit('confirm')">
                {{ props.submitLabel ?? "Confirm" }}
            </AlertDialogAction>
        </AlertDialogFooter>
    </AlertDialogContent>
</template>
