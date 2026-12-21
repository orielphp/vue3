import { ref } from "vue";
import type { Ref } from "vue";
import type { SharedNotification } from "@/lib/orielShared";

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

/** The toast shape core sends everywhere, so a broadcast toast with actions and an icon fits the store. */
export type InlineNotification = SharedNotification;

export interface InlineEffect {
    id: string;
    type: string;
    [key: string]: unknown;
}

export interface InlineBag {
    notifications?: InlineNotification[];
    effects?: InlineEffect[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => value === undefined || typeof value === "string";

/**
 * The bag a write's answer carries under `oriel`, or undefined when there is none worth pushing.
 * A body that is not an object, a member that is not a list, and an entry without its string id
 * (and type, for an effect) or with a title or body that is not text are dropped, never thrown on
 * (ADR-0002): a wrong shaped bag speaks nothing, and the write's own failure message stands.
 */
export function inlineBagOf(body: unknown): InlineBag | undefined {
    const raw = isRecord(body) ? body.oriel : undefined;

    if (!isRecord(raw)) {
        return undefined;
    }

    const notifications = (Array.isArray(raw.notifications) ? raw.notifications : []).filter(
        (entry): entry is InlineNotification => isRecord(entry) && typeof entry.id === "string" && isText(entry.title) && isText(entry.body),
    );
    const effects = (Array.isArray(raw.effects) ? raw.effects : []).filter(
        (entry): entry is InlineEffect => isRecord(entry) && typeof entry.id === "string" && typeof entry.type === "string",
    );

    return notifications.length === 0 && effects.length === 0
        ? undefined
        : { ...(notifications.length > 0 ? { notifications } : {}), ...(effects.length > 0 ? { effects } : {}) };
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
