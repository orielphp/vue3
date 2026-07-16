<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { computed } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { type OrielActionConfirm, type OrielActionMethod, useOrielAction } from "../composables/orielAction";
import { surfaceColor } from "../lib/colorVariant";

// `class` is an optional override on the trigger button so a host context can
// make the action compact (row actions) through the existing cn() merge,
// without a size wire API (ADR-0012 D4). It never reaches the dialog buttons.
const props = defineProps<{
    label?: string;
    action?: string;
    method?: OrielActionMethod;
    url?: string;
    urlInNewTab?: boolean;
    color?: string;
    disabled?: boolean;
    confirm?: OrielActionConfirm;
    class?: HTMLAttributes["class"];
}>();

const surface = computed(() => surfaceColor(props.color, "action"));

// The fire/confirm-gate/pending behaviour is owned by the shared composable
// (ADR-0015 D4); this component is the button presentation over it, and a
// dropdown menu item is the second presentation. Extracting it must not change
// this component's observable behaviour, which its test suite pins.
const { processing, fire } = useOrielAction(props);
</script>

<template>
    <AlertDialog v-if="confirm">
        <AlertDialogTrigger as-child>
            <Button :variant="surface.variant" :class="cn(surface.class, props.class)" :disabled="disabled || processing">
                <LoaderCircle v-if="processing" class="size-4 animate-spin" />
                {{ label }}
            </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>{{ confirm.heading ?? "Are you sure?" }}</AlertDialogTitle>
                <AlertDialogDescription v-if="confirm.description">{{ confirm.description }}</AlertDialogDescription>
                <AlertDialogDescription v-else class="sr-only">Please confirm this action.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>{{ confirm.cancelLabel ?? "Cancel" }}</AlertDialogCancel>
                <AlertDialogAction :variant="surface.variant" :class="surface.class" @click="fire">
                    {{ confirm.submitLabel ?? "Confirm" }}
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>

    <Button v-else :variant="surface.variant" :class="cn(surface.class, props.class)" :disabled="disabled || processing" @click="fire">
        <LoaderCircle v-if="processing" class="size-4 animate-spin" />
        {{ label }}
    </Button>
</template>
