<script setup lang="ts">
import { router, usePage } from "@inertiajs/vue3";
import { Bell, X } from "@lucide/vue";
import { computed, ref } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { resolveIcon } from "@/lib/iconRegistry";
import { navigableUrl } from "@/lib/navigableUrl";
import { useInlineSides } from "@/composables/orielDirection";
import { useOrielPropPoll } from "@/composables/orielPoll";
import type { OrielNode } from "@/protocol";
import OrielAction from "@/components/OrielAction.vue";

/** One stored notification as core's `DatabaseNotifications::share()` sends it. */
interface StoredNotification {
    id: string;
    title?: string;
    body?: string;
    status?: string;
    icon?: string;
    unread?: true;
    date: string;
    /** Stored action nodes: a url, v5's close, markAsRead, markAsUnread, postToUrl and dispatch, written when sent. */
    actions?: OrielNode[];
}

interface SharedNotifications {
    unread: number;
    notifications: StoredNotification[];
    polling?: string;
    urls: { markAllAsRead: string; clear: string; close: string; markAsRead: string; markAsUnread: string; post: string };
}

/**
 * v5's database notifications slide over (core ADR-0169): the bell with its unread count, the
 * panel with Mark all as read and Clear, a close button per notification, the empty state, and
 * polling as the server configures it. Read from the `orielDatabaseNotifications` shared prop;
 * the shell draws it when that prop is present.
 */
const props = defineProps<{
    labels: {
        notifications: string;
        markAllAsRead: string;
        clear: string;
        closeNotification: string;
        empty: string;
        emptyDescription: string;
    };
}>();

const { end } = useInlineSides();

const PROP = "orielDatabaseNotifications";
const page = usePage();
const shared = computed(() => page.props[PROP] as SharedNotifications | null | undefined);
const notifications = computed(() => shared.value?.notifications ?? []);
const unread = computed(() => shared.value?.unread ?? 0);

const STATUS_CLASSES: Record<string, string> = {
    success: "text-success",
    warning: "text-warning",
    danger: "text-destructive",
    info: "text-info",
};

/** v5's interval strings, `30s` or `500ms`; anything else polls never. */
function milliseconds(interval: string | undefined): number | undefined {
    const match = interval?.match(/^(\d+)(ms|s)$/);

    return match === null || match === undefined ? undefined : Number(match[1]) * (match[2] === "s" ? 1000 : 1);
}

// The region poll's module, so the bell is a background read that keeps form errors, stops in a
// hidden tab and backs off on a failing server, as every other renderer poll (core ADR-0163).
useOrielPropPoll(PROP, computed(() => milliseconds(shared.value?.polling)));

const visit = { preserveScroll: true, preserveState: true } as const;

// The shell outlives a visit, so the panel closes itself where v5's page change would unmount it.
const opened = ref(false);

function markAllAsRead(): void {
    if (shared.value !== null && shared.value !== undefined) {
        router.post(shared.value.urls.markAllAsRead, {}, visit);
    }
}

function clear(): void {
    if (shared.value !== null && shared.value !== undefined) {
        router.delete(shared.value.urls.clear, visit);
    }
}

function close(id: string, onFinish?: () => void): void {
    if (shared.value !== null && shared.value !== undefined) {
        router.delete(shared.value.urls.close.replace("{id}", encodeURIComponent(id)), { ...visit, ...(onFinish === undefined ? {} : { onFinish }) });
    }
}

type StoredActionProps = { url?: string; urlInNewTab?: boolean; close?: boolean; markAsRead?: boolean; markAsUnread?: boolean; postToUrl?: boolean; event?: string; eventData?: unknown };

const writes = (node: OrielNode) => {
    const props = (node.props ?? {}) as StoredActionProps;

    return props.close === true || props.markAsRead === true || props.markAsUnread === true;
};

// A same tab url waits for the write, so the visit cannot cancel it; OrielAction then fires nothing.
// A new tab opens inside the click, from OrielAction.
function drawn(node: OrielNode): OrielNode {
    const props = (node.props ?? {}) as StoredActionProps;

    if (props.postToUrl !== true && (!writes(node) || props.url === undefined || props.urlInNewTab === true)) {
        return node;
    }

    const { url: _url, ...rest } = node.props ?? {};

    return { ...node, props: rest };
}

// v5's `getAlpineClickHandler()` order: close, then markAsRead, then markAsUnread.
function runStored(id: string, index: number, node: OrielNode): void {
    const props = (node.props ?? {}) as StoredActionProps;

    // v5's `dispatch()`: a window event, as the `event` effect fires one (OrielModalHost).
    if (props.event !== undefined && props.event !== "") {
        window.dispatchEvent(new CustomEvent(props.event, { detail: props.eventData ?? {} }));
    }

    const url = navigableUrl(props.url, `notification action "${String(node.props?.label ?? "")}"`);

    if (url !== undefined && props.urlInNewTab !== true) {
        opened.value = false;
    }

    // v5's `postToUrl()`: the server reads the url from the reader's own row, runs the action's
    // write and forwards this post there, so the panel never sends the url it was shown.
    if (props.postToUrl === true && shared.value !== null && shared.value !== undefined) {
        router.post(shared.value.urls.post.replace("{id}", encodeURIComponent(id)).replace("{action}", String(index)), {}, visit);

        return;
    }

    if (!writes(node) || shared.value === null || shared.value === undefined) {
        return;
    }

    const onFinish = url === undefined || props.urlInNewTab === true ? undefined : () => router.visit(url);

    if (props.close === true) {
        close(id, onFinish);

        return;
    }

    const target = props.markAsRead === true ? shared.value.urls.markAsRead : shared.value.urls.markAsUnread;
    router.post(target.replace("{id}", encodeURIComponent(id)), {}, { ...visit, ...(onFinish === undefined ? {} : { onFinish }) });
}
</script>

<template>
    <Sheet v-if="shared !== null && shared !== undefined" v-model:open="opened">
        <SheetTrigger as-child>
            <Button
                variant="ghost"
                size="icon"
                class="relative size-9"
                :aria-label="unread > 0 ? `${props.labels.notifications}, ${unread}` : props.labels.notifications"
                data-slot="shell-notifications-trigger"
            >
                <Bell aria-hidden="true" />
                <Badge v-if="unread > 0" class="absolute -end-1 -top-1 h-5 min-w-5 px-1 tabular-nums" aria-hidden="true" data-slot="shell-notifications-badge">{{ unread }}</Badge>
            </Button>
        </SheetTrigger>
        <SheetContent :side="end" class="flex flex-col gap-0" data-slot="shell-notifications">
            <SheetHeader class="border-border border-b">
                <SheetTitle class="flex items-center gap-2">
                    {{ props.labels.notifications }}
                    <Badge v-if="unread > 0" variant="secondary" class="tabular-nums">{{ unread }}</Badge>
                </SheetTitle>
                <!-- reka names a description on the panel; the empty state draws its own. -->
                <SheetDescription v-if="notifications.length > 0" class="sr-only">{{ props.labels.notifications }}</SheetDescription>
                <div v-if="notifications.length > 0" class="flex gap-3 text-sm">
                    <Button v-if="unread > 0" variant="link" class="h-auto p-0" data-slot="shell-notifications-mark-all" @click="markAllAsRead">{{ props.labels.markAllAsRead }}</Button>
                    <Button variant="link" class="text-destructive h-auto p-0" data-slot="shell-notifications-clear" @click="clear">{{ props.labels.clear }}</Button>
                </div>
            </SheetHeader>
            <div v-if="notifications.length === 0" class="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center" data-slot="shell-notifications-empty">
                <div class="bg-muted rounded-full p-3"><Bell class="text-muted-foreground size-6" aria-hidden="true" /></div>
                <SheetDescription class="text-foreground text-base font-medium">{{ props.labels.empty }}</SheetDescription>
                <p class="text-muted-foreground text-sm">{{ props.labels.emptyDescription }}</p>
            </div>
            <ul v-else class="divide-border flex-1 divide-y overflow-y-auto" data-slot="shell-notifications-list">
                <li
                    v-for="item in notifications"
                    :key="item.id"
                    class="flex items-start gap-3 p-4"
                    :class="item.unread === true ? 'inset-shadow-[2px_0_0_0_var(--primary)] rtl:inset-shadow-[-2px_0_0_0_var(--primary)]' : ''"
                    :data-unread="item.unread === true ? '' : undefined"
                    data-slot="shell-notification"
                >
                    <component
                        :is="resolveIcon(item.icon)"
                        v-if="item.icon !== undefined && resolveIcon(item.icon) !== null"
                        class="mt-0.5 size-5 shrink-0"
                        :class="item.status === undefined ? '' : STATUS_CLASSES[item.status]"
                        aria-hidden="true"
                    />
                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                        <p v-if="item.title !== undefined" class="text-sm font-medium">{{ item.title }}</p>
                        <p v-if="item.body !== undefined" class="text-muted-foreground text-sm">{{ item.body }}</p>
                        <p class="text-muted-foreground text-xs">{{ item.date }}</p>
                        <div v-if="item.actions !== undefined" class="flex flex-wrap items-center gap-3 text-sm" data-slot="shell-notification-actions">
                            <OrielAction v-for="(action, index) in item.actions" :key="action.key ?? index" :node="drawn(action)" class="h-auto p-0" @dispatched="runStored(item.id, index, action)" />
                        </div>
                    </div>
                    <Button
                        variant="ghost"
                        size="icon"
                        class="size-7 shrink-0"
                        :aria-label="item.title === undefined ? props.labels.closeNotification : `${props.labels.closeNotification}: ${item.title}`"
                        data-slot="shell-notification-close"
                        @click="close(item.id)"
                    >
                        <X aria-hidden="true" />
                    </Button>
                </li>
            </ul>
        </SheetContent>
    </Sheet>
</template>
