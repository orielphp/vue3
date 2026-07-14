<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { computed, watch } from "vue";
import { toast } from "vue-sonner";
import { Toaster } from "@/components/ui/sonner";

// This package ships class names only (ADR-0003), so vue-sonner's structural
// stylesheet is not bundled here; the host imports 'vue-sonner/style.css' once
// where it mounts <OrielToaster />.

interface OrielNotification {
    id: string;
    title: string;
    body?: string;
    status?: "success" | "warning" | "danger" | "info";
    duration?: number;
}

// vue-sonner's theme does not follow a class-based dark toggle on its own, so
// the host passes its resolved appearance; 'system' follows the OS otherwise.
withDefaults(defineProps<{ theme?: "light" | "dark" | "system" }>(), { theme: "system" });

const page = usePage();

const notifications = computed<OrielNotification[]>(() => {
    const shared = page.props.oriel as { notifications?: OrielNotification[] } | undefined;

    return shared?.notifications ?? [];
});

// Filament's status vocabulary maps onto vue-sonner. `danger` has no direct
// variant, so it maps to the error toast (ADR-0007).
const toastFor = {
    success: toast.success,
    warning: toast.warning,
    info: toast.info,
    danger: toast.error,
} as const;

// Each notification is shown once. The server-assigned id guards a re-toast
// when the same shared prop resurfaces (a partial reload or a re-render);
// server-side flash already makes it one-shot.
const seen = new Set<string>();

watch(
    notifications,
    (list) => {
        for (const notification of list) {
            if (seen.has(notification.id)) {
                continue;
            }

            seen.add(notification.id);

            const fire = notification.status ? toastFor[notification.status] : toast;
            fire(notification.title, {
                id: notification.id,
                description: notification.body,
                duration: notification.duration,
            });
        }
    },
    { immediate: true },
);
</script>

<template>
    <Toaster :theme="theme" rich-colors />
</template>
