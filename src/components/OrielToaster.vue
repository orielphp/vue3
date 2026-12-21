<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { computed, h, onMounted, watch } from "vue";
import type { Component } from "vue";
import { toast } from "vue-sonner";
import { Toaster } from "@/components/ui/sonner";
import { inlineNotifications } from "@/lib/inlineBag";
import { resolveIcon } from "@/lib/iconRegistry";
import { ownEntry } from "@/lib/ownEntry";
import { stringifyJson } from "@/lib/json";
import { orielShared, type SharedNotification } from "@/lib/orielShared";
import { useInlineSides } from "@/composables/orielDirection";
import { forgetClosedNotifications, shouldShowNotification } from "@/lib/notifications";
import { textColor, textColorInheritingPrimary } from "@/lib/colorVariant";
import OrielToastActions from "@/components/toast/OrielToastActions.vue";

// This package ships class names only, so vue-sonner's structural stylesheet is not bundled; the
// host imports 'vue-sonner/style.css' once where it mounts <OrielToaster />.

type OrielNotification = SharedNotification;
type NotificationStatus = NonNullable<SharedNotification["status"]>;

// Where the toasts sit. v5 configures this globally through `Notifications::alignment()` and
// `verticalAlignment()`; Oriel has no core surface for the toaster, so these are props on the
// host-mounted component, as the global search's are.
//
// The names are v5's two enums. Start and Left, End and Right are aliases in v5's stylesheet, so
// they are here too. Justify and Between are not reproduced: v5 accepts both but has no CSS rule
// for either, so they would be inert.
type ToasterAlignment = "start" | "left" | "center" | "end" | "right";
type ToasterVerticalAlignment = "start" | "center" | "end";

// vue-sonner's theme does not follow a class-based dark toggle, so the host passes its resolved
// appearance; 'system' follows the OS.
const props = withDefaults(
    defineProps<{
        theme?: "light" | "dark" | "system";
        alignment?: ToasterAlignment;
        verticalAlignment?: ToasterVerticalAlignment;
    }>(),
    // v5's defaults: end (right in left to right), top.
    { theme: "system", alignment: "end", verticalAlignment: "start" },
);

// vue-sonner carries both axes in one `position` prop with six members and no vertically centred
// one. The horizontal axis maps straight through and the vertical picks the edge toasts slide in
// from; the centred case is placed by one rule in `styles/oriel.css` keyed on the class below,
// keeping the top slide-in a reader knows from the default.
// `start` and `end` follow the page direction; `left` and `right` stay physical, as v5's do.
const { dir, start, end } = useInlineSides();

const horizontal = computed<"left" | "center" | "right">(() => {
    const named = { start: start.value, left: "left", center: "center", end: end.value, right: "right" } as const;

    return named[props.alignment];
});

const position = computed(
    () => `${props.verticalAlignment === "end" ? "bottom" : "top"}-${horizontal.value}` as const,
);

// vue-sonner puts a `class` prop on the `[data-sonner-toaster]` list element, which the rule in
// oriel.css selects.
const positionClass = computed(() => (props.verticalAlignment === "center" ? "oriel-toaster-middle" : undefined));

const page = usePage();

// A non-navigating request produces no Inertia response, so its notifications arrive inline in the
// response body and land in the inlineBag store. Concatenating keeps one delivery path, with the
// same seen-id bookkeeping whatever the transport.
const inline = inlineNotifications();

const shared = computed(() => orielShared(page));

const notifications = computed<OrielNotification[]>(() => [...(shared.value?.notifications ?? []), ...inline.value]);

// The toast container's accessible name. vue-sonner appends the hotkey reaching the container,
// which sits outside the tab order, so the announced hint must be translatable like any chrome.
const containerLabel = computed(() => shared.value?.toasts?.container ?? "Notifications");

// The status vocabulary maps onto vue-sonner; `danger` has no direct variant, so it maps to the
// error toast.
const toastFor = {
    success: toast.success,
    warning: toast.warning,
    info: toast.info,
    danger: toast.error,
} as const;

// The lucide name each status implies when no icon() was set. vue-sonner's own status glyph
// normally renders it; this map serves the one case that glyph cannot, an iconColor() with no
// icon(), where the icon must come from the registry to be colourable.
const STATUS_ICON: Record<NotificationStatus, string> = {
    success: "circle-check",
    warning: "triangle-alert",
    danger: "octagon-x",
    info: "info",
};

/**
 * Each notification is shown once, keyed on its server id, a repeat updating in place. The
 * bookkeeping lives in `lib/notifications`, because a close-notification effect, consumed in the
 * effects host, must forget an id as well as dismiss it.
 */

/**
 * The icon vue-sonner should render, or undefined for the status glyph. A functional component,
 * because the colour is a class and vue-sonner renders this through resolveDynamicComponent.
 */
function iconFor(notification: OrielNotification): (() => unknown) | undefined {
    const implied = notification.iconColor !== undefined && notification.status !== undefined ? ownEntry(STATUS_ICON, notification.status) : undefined;
    const name = notification.icon ?? implied;

    if (name === undefined) {
        return undefined;
    }

    const component: Component | null = resolveIcon(name);

    if (component === null) {
        // Unknown name: render nothing and let the status glyph stand.
        return undefined;
    }

    // iconColor defaults to the status colour, v5's getBaseIconColor() ?? getStatus(); an unset
    // status leaves it inherited. A status toast is a solid fill, where an explicit primary
    // inherits as ADR-0035 has an in-toast action do; a plain toast draws the primary token.
    const resolve = notification.status === undefined ? textColor : textColorInheritingPrimary;
    const colour = resolve(notification.iconColor ?? notification.status, "notification icon");

    return () => h(component, { class: ["size-4", colour] });
}

/**
 * The description vue-sonner should render: the body line, or the actions component when the
 * notification has actions. vue-sonner renders a non-string description as a real dynamic
 * component, which lets the buttons be OrielAction (its `action` slot stringifies what it is
 * given).
 */
function descriptionFor(notification: OrielNotification, body: string | undefined): string | (() => unknown) | undefined {
    const actions = notification.actions;

    if (actions === undefined || actions.length === 0) {
        return body;
    }

    return () => h(OrielToastActions, { toastId: notification.id, body, actions });
}

/**
 * vue-sonner auto-dismisses on a finite duration and never on Infinity, so 'persistent' maps to
 * Infinity. An unset duration stays undefined so the toaster's default applies.
 */
function durationFor(notification: OrielNotification): number | undefined {
    if (notification.duration === undefined) {
        return undefined;
    }

    return notification.duration === "persistent" ? Infinity : Number(notification.duration);
}

// Raises a toast for each notification not already on screen in this form. vue-sonner drops a
// toast() published before the vendored <Toaster> has mounted and subscribed, so the first flush
// runs on mount: a notification present at first render (the flash, redirect and remount path
// every notification takes) is shown rather than lost. The watch covers later arrivals.
function flush(list: OrielNotification[]): void {
    forgetClosedNotifications(new Set(list.map((notification) => notification.id)));

    for (const notification of list) {
        if (! shouldShowNotification(notification.id, stringifyJson(notification))) {
            continue;
        }

        // vue-sonner always draws its title line, so a toast with no title puts its body there
        // rather than leaving the line empty.
        const fire = (notification.status === undefined ? undefined : ownEntry(toastFor, notification.status)) ?? toast;
        fire(notification.title ?? notification.body ?? "", {
            id: notification.id,
            description: descriptionFor(notification, notification.title === undefined ? undefined : notification.body),
            duration: durationFor(notification),
            icon: iconFor(notification),
        });
    }

    // The inline bag's notifications are this toaster's alone, so what it has shown leaves the bag.
    if (inline.value.length > 0) {
        inline.value = [];
    }
}

onMounted(() => flush(notifications.value));
watch(notifications, flush);
</script>

<template>
    <!--
      No `rich-colors`: vue-sonner's status palette fails WCAG AA in light mode. Status surfaces
      take the Oriel tokens through vue-sonner's `--normal-*` hooks in oriel.css, keyed on each
      toast's `data-type`.
    -->
    <Toaster :theme="theme" :position="position" :dir="dir" :class="positionClass" :container-aria-label="containerLabel" />
</template>
