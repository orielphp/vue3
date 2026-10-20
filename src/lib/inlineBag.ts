import { ref } from "vue";
import type { Ref } from "vue";

/**
 * The client side of the inline oriel bag. Notifications normally ride the session flash as the
 * Inertia prop `oriel.notifications`, but a non-navigating request produces no Inertia response,
 * and a flashed notification would surface later on an unrelated page. So the endpoint returns its
 * bag in the response body and this module holds it.
 *
 * OrielToaster and OrielModalHost concatenate this store onto the shared prop they read, so
 * delivery stays single: the same computed, the same seen-id dedupe, the same tolerance for
 * unknown effect types.
 */

export interface InlineNotification {
    id: string;
    title?: string;
    body?: string;
    status?: "success" | "warning" | "danger" | "info";
    duration?: number;
}

export interface InlineEffect {
    id: string;
    type: string;
    [key: string]: unknown;
}

export interface InlineBag {
    notifications?: InlineNotification[];
    effects?: InlineEffect[];
}

// Module-level rather than provide/inject: the poster is a plain function
// called from a cell's event handler, not a component with an injection
// context, and the consumers are singletons mounted once by the host.
const notifications: Ref<InlineNotification[]> = ref([]);
const effects: Ref<InlineEffect[]> = ref([]);

export function inlineNotifications(): Ref<InlineNotification[]> {
    return notifications;
}

export function inlineEffects(): Ref<InlineEffect[]> {
    return effects;
}

/**
 * Appends a bag returned by a non-navigating request. Appends rather than replaces, as the
 * server-side flash does, so two quick failures both speak. A new array identity makes the
 * consumers' computeds re-evaluate; the seen-id sets stop a re-toast.
 */
export function pushInlineBag(bag: InlineBag | undefined): void {
    if (bag?.notifications?.length) {
        notifications.value = [...notifications.value, ...bag.notifications];
    }

    if (bag?.effects?.length) {
        effects.value = [...effects.value, ...bag.effects];
    }
}

/** Test and route-teardown helper; never called in the normal render path. */
export function resetInlineBag(): void {
    notifications.value = [];
    effects.value = [];
}
