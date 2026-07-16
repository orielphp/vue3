<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { computed } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { type OrielActionConfirm, type OrielActionMethod, useOrielAction } from "../composables/orielAction";
import { surfaceColor } from "../lib/colorVariant";
import OrielConfirmDialog from "./OrielConfirmDialog.vue";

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
        <OrielConfirmDialog
            :heading="confirm.heading"
            :description="confirm.description"
            :submit-label="confirm.submitLabel"
            :cancel-label="confirm.cancelLabel"
            :surface="surface"
            @confirm="fire"
        />
    </AlertDialog>

    <Button v-else :variant="surface.variant" :class="cn(surface.class, props.class)" :disabled="disabled || processing" @click="fire">
        <LoaderCircle v-if="processing" class="size-4 animate-spin" />
        {{ label }}
    </Button>
</template>
