<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { computed, onMounted, watch } from "vue";
import { toast } from "vue-sonner";
import { Toaster } from "@/components/ui/sonner";
import { inlineNotifications } from "@/lib/inlineBag";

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

// A non-navigating cell edit (ADR-0033 D1) produces no Inertia response, so its
// notifications cannot ride the shared prop; they arrive inline in the response
// body and land in the inlineBag store instead. Concatenating here keeps ONE
// delivery path: the same computed, the same seen-id dedupe below, whichever
// transport carried the payload.
const inline = inlineNotifications();

const notifications = computed<OrielNotification[]>(() => {
    const shared = page.props.oriel as { notifications?: OrielNotification[] } | undefined;

    return [...(shared?.notifications ?? []), ...inline.value];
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

// Raise a toast for each not-yet-seen notification. vue-sonner drops a toast()
// published before the vendored <Toaster> has mounted and subscribed to its
// store, so the first flush waits for mount rather than running during setup.
// onMounted runs after the child <Toaster> has mounted and subscribed, so a
// notification present at first render (the flash then redirect then remount
// path, which every Oriel notification takes) is shown rather than lost. The
// watch then covers notifications that arrive reactively while OrielToaster
// stays mounted.
function flush(list: OrielNotification[]): void {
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
}

onMounted(() => flush(notifications.value));
watch(notifications, flush);
</script>

<template>
    <!--
      No `rich-colors`: vue-sonner's built-in status palette failed WCAG AA in
      light mode (ADR-0010 amendment). Status surfaces are coloured from the
      Oriel tokens through vue-sonner's `--normal-*` hooks in oriel.css, keyed on
      the `data-type` each toastFor entry sets. One theming system.
    -->
    <Toaster :theme="theme" />
</template>
