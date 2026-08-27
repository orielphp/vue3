<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { computed, h, onMounted, watch } from "vue";
import type { Component } from "vue";
import { toast } from "vue-sonner";
import { Toaster } from "@/components/ui/sonner";
import { inlineNotifications } from "@/lib/inlineBag";
import { resolveIcon } from "@/lib/iconRegistry";
import { shouldShowNotification } from "@/lib/notifications";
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

// Where the toasts sit (ADR-0071). Filament v5 configures this globally from a
// service provider through `Notifications::alignment()` and
// `verticalAlignment()`; Oriel has no core surface for the toaster at all, so
// these land as props on the host-mounted component, the same shape ADR-0052
// used for the global search's `keyBindings` and `debounceMs`.
//
// The names are v5's two enums. `Alignment::Start`/`Left` and `End`/`Right` are
// aliases in v5's own stylesheet (`notifications.css` maps both members of each
// pair to the same `items-*` rule), so they are aliases here too rather than
// four distinct positions. `Alignment::Justify` and `Alignment::Between` are
// NOT reproduced: both are legal enum cases in v5 and settable through the
// setter, but neither has a `fi-align-*` rule anywhere in
// `packages/notifications/resources/css/notifications.css`, so passing one is a
// silent no-op. An inert control is not ported (the parity-is-the-floor
// doctrine, and the precedent of v5's dead column-manager trigger).
type ToasterAlignment = "start" | "left" | "center" | "end" | "right";
type ToasterVerticalAlignment = "start" | "center" | "end";

// vue-sonner's theme does not follow a class-based dark toggle on its own, so
// the host passes its resolved appearance; 'system' follows the OS otherwise.
const props = withDefaults(
    defineProps<{
        theme?: "light" | "dark" | "system";
        alignment?: ToasterAlignment;
        verticalAlignment?: ToasterVerticalAlignment;
    }>(),
    // v5's own defaults: `Alignment::Right`, `VerticalAlignment::Start`
    // (`Livewire/Notifications.php:22,24`).
    { theme: "system", alignment: "right", verticalAlignment: "start" },
);

// vue-sonner carries the two axes in ONE `position` prop with six members, and
// it has no vertically centred member. So the horizontal axis maps straight
// through, the vertical axis picks the edge the toasts slide in from, and the
// centred case is placed by one authored rule in `styles/oriel.css` keyed on
// the class below, exactly as the toast status surfaces are (ADR-0010
// amendment). The edge stays `top` under centring so the slide-in direction
// remains the one a reader already knows from the default.
const HORIZONTAL: Record<ToasterAlignment, "left" | "center" | "right"> = {
    start: "left",
    left: "left",
    center: "center",
    end: "right",
    right: "right",
};

const position = computed(
    () => `${props.verticalAlignment === "end" ? "bottom" : "top"}-${HORIZONTAL[props.alignment]}` as const,
);

// vue-sonner puts a `class` prop straight onto the `[data-sonner-toaster]` list
// element, which is what the rule in oriel.css selects.
const positionClass = computed(() => (props.verticalAlignment === "center" ? "oriel-toaster-middle" : undefined));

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
 * Each notification is shown once, keyed on the server-assigned id, with the
 * ADR-0035 N1b update-in-place semantics. The bookkeeping itself now lives in
 * `lib/notifications`, because a close-notification effect (ADR-0065 D3) has to
 * forget an id as well as dismiss it, and that effect is consumed in the effects
 * host rather than here.
 */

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
        if (! shouldShowNotification(notification.id, JSON.stringify(notification))) {
            continue;
        }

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
    <Toaster :theme="theme" :position="position" :class="positionClass" :container-aria-label="containerLabel" />
</template>
