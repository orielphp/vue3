<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { computed, h, onMounted, watch } from "vue";
import type { Component } from "vue";
import { toast } from "vue-sonner";
import { Toaster } from "@/components/ui/sonner";
import { inlineNotifications } from "@/lib/inlineBag";
import { resolveIcon } from "@/lib/iconRegistry";
import { textColor } from "@/lib/colorVariant";
import type { OrielNode } from "@/protocol";
import OrielToastActions from "@/components/toast/OrielToastActions.vue";

// This package ships class names only (ADR-0003), so vue-sonner's structural
// stylesheet is not bundled here; the host imports 'vue-sonner/style.css' once
// where it mounts <OrielToaster />.

type NotificationStatus = "success" | "warning" | "danger" | "info";

interface OrielNotification {
    id: string;
    title: string;
    body?: string;
    status?: NotificationStatus;
    // ADR-0035 N1a: the duration field carries either milliseconds or the
    // 'persistent' sentinel, matching the verified Filament v5 encoding.
    duration?: number | string;
    icon?: string;
    iconColor?: string;
    actions?: OrielNode[];
}

// vue-sonner's theme does not follow a class-based dark toggle on its own, so
// the host passes its resolved appearance; 'system' follows the OS otherwise.
withDefaults(defineProps<{ theme?: "light" | "dark" | "system" }>(), { theme: "system" });

const page = usePage();

// A non-navigating cell edit (ADR-0033 D1) produces no Inertia response, so its
// notifications cannot ride the shared prop; they arrive inline in the response
// body and land in the inlineBag store instead. Concatenating here keeps ONE
// delivery path: the same computed, the same seen-id bookkeeping below,
// whichever transport carried the payload.
const inline = inlineNotifications();

const shared = computed(() => page.props.oriel as { notifications?: OrielNotification[]; toasts?: { container?: string } } | undefined);

const notifications = computed<OrielNotification[]>(() => [...(shared.value?.notifications ?? []), ...inline.value]);

// The toast container's accessible name (ADR-0035 N4b). vue-sonner appends the
// hotkey that reaches the container to whatever this says, and the container sits
// deliberately outside the tab order, so the announced hint has to be
// translatable like any other chrome (ADR-0014).
const containerLabel = computed(() => shared.value?.toasts?.container ?? "Notifications");

// Filament's status vocabulary maps onto vue-sonner. `danger` has no direct
// variant, so it maps to the error toast (ADR-0007).
const toastFor = {
    success: toast.success,
    warning: toast.warning,
    info: toast.info,
    danger: toast.error,
} as const;

// The lucide name each status implies when no icon() was set (ADR-0035 N1c). A
// status keeps its icon, as it does in v5, and it is normally vue-sonner's own
// status glyph that renders it; this map exists for the one case that glyph
// cannot serve, an iconColor() with no icon(), where the icon has to come from
// the registry to be colourable.
const STATUS_ICON: Record<NotificationStatus, string> = {
    success: "circle-check",
    warning: "triangle-alert",
    danger: "octagon-x",
    info: "info",
};

/**
 * Each notification is shown once, keyed on the server-assigned id. A repeat of
 * an id already on screen UPDATES that toast rather than stacking a second one
 * (ADR-0035 N1b): vue-sonner keys on the id passed here, so re-publishing with
 * the same id replaces its content in place. An IDENTICAL repeat is skipped,
 * because a resurfaced prop or a re-render must not restart a toast's timer.
 *
 * The signature is the whole payload, so any visible change counts as a change.
 * One map serves both delivery paths (the shared prop and the inline bag).
 */
const seen = new Map<string, string>();

/**
 * The icon vue-sonner should render, or undefined to leave it to the status
 * glyph. A functional component rather than a component reference, because the
 * colour has to be applied as a class and vue-sonner renders this through
 * resolveDynamicComponent.
 */
function iconFor(notification: OrielNotification): (() => unknown) | undefined {
    const implied = notification.iconColor !== undefined && notification.status !== undefined ? STATUS_ICON[notification.status] : undefined;
    const name = notification.icon ?? implied;

    if (name === undefined) {
        return undefined;
    }

    const component: Component | null = resolveIcon(name);

    if (component === null) {
        // Unknown name: render nothing and let the status glyph stand, the
        // ADR-0002 tolerant runtime as ADR-0024 applied it to icons.
        return undefined;
    }

    // iconColor defaults to the status colour, matching v5's
    // getBaseIconColor() ?? getStatus(); an unset status leaves it inheriting.
    const colour = textColor(notification.iconColor ?? notification.status, "notification icon");

    return () => h(component, { class: ["size-4", colour] });
}

/**
 * The description vue-sonner should render: the plain body line, or the actions
 * component when the notification carries actions. vue-sonner renders a
 * non-string description as a real dynamic component inside its own description
 * element, which is what lets the buttons be OrielAction rather than a
 * toast-sized reimplementation of one (its `action` slot stringifies whatever it
 * is given, so it cannot host a component at all).
 */
function descriptionFor(notification: OrielNotification): string | (() => unknown) | undefined {
    const actions = notification.actions;

    if (actions === undefined || actions.length === 0) {
        return notification.body;
    }

    return () => h(OrielToastActions, { toastId: notification.id, body: notification.body, actions });
}

/**
 * vue-sonner auto-dismisses on a finite duration and never on Infinity, so the
 * wire's 'persistent' sentinel maps to Infinity here (ADR-0035 N1a). An unset
 * duration stays undefined so the toaster's own default applies.
 */
function durationFor(notification: OrielNotification): number | undefined {
    if (notification.duration === undefined) {
        return undefined;
    }

    return notification.duration === "persistent" ? Infinity : Number(notification.duration);
}

// Raise a toast for each notification not already on screen in this exact form.
// vue-sonner drops a toast() published before the vendored <Toaster> has mounted
// and subscribed to its store, so the first flush waits for mount rather than
// running during setup. onMounted runs after the child <Toaster> has mounted and
// subscribed, so a notification present at first render (the flash then redirect
// then remount path, which every Oriel notification takes) is shown rather than
// lost. The watch then covers notifications that arrive reactively while
// OrielToaster stays mounted.
function flush(list: OrielNotification[]): void {
    for (const notification of list) {
        const signature = JSON.stringify(notification);

        if (seen.get(notification.id) === signature) {
            continue;
        }

        seen.set(notification.id, signature);

        const fire = notification.status ? toastFor[notification.status] : toast;
        fire(notification.title, {
            id: notification.id,
            description: descriptionFor(notification),
            duration: durationFor(notification),
            icon: iconFor(notification),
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
    <Toaster :theme="theme" :container-aria-label="containerLabel" />
</template>
