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
import type { SurfaceColor } from "../lib/colorVariant";

// The shared confirm dialog content, mounted inside the per-adapter AlertDialog
// shell (OrielAction's uncontrolled trigger, OrielActionGroup's controlled
// open). It owns the four English default strings in one place, and the confirm
// button binds the resolved surface variant and class. The parent listens for
// `confirm` to run the action.
const props = defineProps<{
    heading?: string;
    description?: string;
    submitLabel?: string;
    cancelLabel?: string;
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
            <AlertDialogCancel>{{ props.cancelLabel ?? "Cancel" }}</AlertDialogCancel>
            <AlertDialogAction :variant="props.surface.variant" :class="props.surface.class" @click="emit('confirm')">
                {{ props.submitLabel ?? "Confirm" }}
            </AlertDialogAction>
        </AlertDialogFooter>
    </AlertDialogContent>
</template>
