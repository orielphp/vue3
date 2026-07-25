import { ref } from "vue";
import type { Ref } from "vue";

/**
 * The client side of the ADR-0033 D4 inline oriel bag.
 *
 * ADR-0007 delivers a notification through Laravel's session flash, shared as
 * the Inertia prop `oriel.notifications`. That works because every mutation
 * before this record was a visit, and a visit produces a response for the
 * shared prop to ride on. An ADR-0033 D1(b) cell edit does not navigate, so a
 * flashed notification would sit in the session and surface later on some
 * unrelated page, which is worse than not sending it.
 *
 * So the edit endpoint returns its bag inline in the response body, and this
 * module holds it. OrielToaster and OrielModalHost each concatenate this store
 * onto the shared prop they already read, which means the delivery path stays
 * single: the same computed, the same seen-id dedupe (ADR-0007), the same
 * unknown-type tolerance for effects (ADR-0018 D1). Nothing here re-implements
 * toasting or effect handling; it only gives a fetch somewhere to put a payload
 * that a visit would have put in the shared prop.
 */

export interface InlineNotification {
    id: string;
    title: string;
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
 * Appends a bag returned by a non-navigating request. Appends rather than
 * replaces, matching the server-side flash discipline (ADR-0007), so two edits
 * failing in quick succession both speak. A new array identity is published so
 * the consumers' computeds re-evaluate; the seen-id sets stop a re-toast.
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
