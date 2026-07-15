<script setup lang="ts">
import { computed, ref } from "vue";
import { router } from "@inertiajs/vue3";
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
import { surfaceColor } from "../lib/colorVariant";

type Method = "get" | "post" | "put" | "patch" | "delete";

interface ActionConfirm {
    heading?: string;
    description?: string;
    submitLabel?: string;
    cancelLabel?: string;
}

const props = defineProps<{
    label?: string;
    action?: string;
    method?: Method;
    url?: string;
    urlInNewTab?: boolean;
    color?: string;
    disabled?: boolean;
    confirm?: ActionConfirm;
}>();

const surface = computed(() => surfaceColor(props.color, "action"));

const processing = ref(false);

// ADR-0008: exactly one of action or url carries the behaviour; if both are
// set, action wins and url is ignored.
function fire(): void {
    if (props.action !== undefined) {
        router.visit(props.action, {
            method: props.method ?? "post",
            preserveScroll: true,
            onStart: () => {
                processing.value = true;
            },
            onFinish: () => {
                processing.value = false;
            },
        });

        return;
    }

    if (props.url === undefined) {
        return;
    }

    if (props.urlInNewTab) {
        window.open(props.url, "_blank", "noopener");

        return;
    }

    router.visit(props.url);
}
</script>

<template>
    <AlertDialog v-if="confirm">
        <AlertDialogTrigger as-child>
            <Button :variant="surface.variant" :class="surface.class" :disabled="disabled || processing">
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

    <Button v-else :variant="surface.variant" :class="surface.class" :disabled="disabled || processing" @click="fire">
        <LoaderCircle v-if="processing" class="size-4 animate-spin" />
        {{ label }}
    </Button>
</template>
