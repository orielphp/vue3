import { usePage } from "@inertiajs/vue3";
import { computed, toValue, watch, type MaybeRefOrGetter } from "vue";
import { isOrielEcho, type OrielEcho } from "@/lib/echo";
import { inlineNotifications } from "@/lib/inlineBag";
import type { SharedNotification } from "@/lib/orielShared";
import { reloadOrielProp } from "@/composables/orielPoll";

/** The event Laravel's broadcast channel sends and Echo's `notification()` listens for, spelled out so the callback can be removed. */
const NOTIFICATION_EVENT = ".Illuminate\\Notifications\\Events\\BroadcastNotificationCreated";

/** The payload free signal `sendToDatabase(..., isEventDispatched: true)` dispatches. */
const DATABASE_EVENT = ".database-notifications.sent";

/** The shared prop the bell reads, which the database event refreshes. */
const BELL_PROP = "orielDatabaseNotifications";

const KEPT = ["id", "title", "body", "status", "duration", "icon", "iconColor", "actions"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => value === undefined || typeof value === "string";

/**
 * The toast a broadcast payload carries, or undefined. Only Oriel's own format is drawn, since an
 * application sends other notifications down the same private channel, and a wrong shape is dropped
 * rather than thrown on, as every other wire read is.
 */
function toastOf(payload: unknown): SharedNotification | undefined {
    if (!isRecord(payload) || payload.format !== "oriel" || typeof payload.id !== "string" || !isText(payload.title) || !isText(payload.body)) {
        return undefined;
    }

    if (payload.actions !== undefined && !Array.isArray(payload.actions)) {
        return undefined;
    }

    return Object.fromEntries(KEPT.filter((key) => payload[key] !== undefined).map((key) => [key, payload[key]])) as unknown as SharedNotification;
}

export interface OrielBroadcastOptions {
    /** The application's Echo. Absent, `window.Echo` is used, as v5's panel does. */
    echo?: MaybeRefOrGetter<OrielEcho | undefined>;
    /** The private channel. Absent, the shared `orielBroadcast` channel the server resolved. */
    channel?: MaybeRefOrGetter<string | null | undefined>;
}

/**
 * Live notifications over the application's own Laravel Echo (v5's broadcast notifications). The
 * renderer opens no socket and imports no Echo: with no Echo, or no channel because the reader is
 * a guest or the application has no broadcaster, this does nothing and says nothing.
 *
 * A broadcast toast goes into the inline store the toaster already draws. The database event
 * reloads the bell's prop. Only this composable's own callbacks are removed on teardown, and the
 * channel is never left, since the application may listen on it too. The shell calls this; a host
 * that draws its own chrome calls it once from its layout.
 */
export function useOrielBroadcast(options: OrielBroadcastOptions = {}): void {
    const page = usePage();
    const shared = computed(() => (page.props.orielBroadcast as { channel?: string } | null | undefined)?.channel);
    const channel = computed(() => toValue(options.channel) ?? shared.value);

    watch(
        channel,
        (name, _previous, onCleanup) => {
            const echo = toValue(options.echo) ?? (window as { Echo?: unknown }).Echo;

            if (name === undefined || name === null || !isOrielEcho(echo)) {
                return;
            }

            const subscription = echo.private(name);
            const toast = (payload: unknown): void => {
                const notification = toastOf(payload);

                if (notification !== undefined) {
                    inlineNotifications().value = [...inlineNotifications().value, notification];
                }
            };
            const bell = (): void => {
                if (page.props[BELL_PROP] !== undefined && page.props[BELL_PROP] !== null) {
                    reloadOrielProp(BELL_PROP);
                }
            };

            subscription.listen(NOTIFICATION_EVENT, toast);
            subscription.listen(DATABASE_EVENT, bell);

            onCleanup(() => {
                subscription.stopListening(NOTIFICATION_EVENT, toast);
                subscription.stopListening(DATABASE_EVENT, bell);
            });
        },
        { immediate: true },
    );
}
