import { toast } from "vue-sonner";

/**
 * The notification bookkeeping OrielToaster keeps, in a module so the effects host can reach it
 * for the close-notification effect. Closing a toast is two operations (dismiss, then forget), so
 * the host cannot just call `toast.dismiss`.
 */

/**
 * Id to payload signature. A repeat of an id whose payload differs re-publishes and vue-sonner
 * updates that toast in place; an identical repeat is skipped, so a resurfaced prop or re-render
 * cannot restart a dismissal timer. One map serves the shared Inertia prop and the inline bag
 * alike.
 */
const seen = new Map<string, string>();

/**
 * Whether this exact payload still needs showing, remembering it if so.
 *
 * @param signature the whole payload, so any visible change counts as a change
 */
export function shouldShowNotification(id: string, signature: string): boolean {
    if (seen.get(id) === signature || seen.get(id) === CLOSED) {
        return false;
    }

    seen.set(id, signature);

    return true;
}

/** The signature of a closed notification, which no payload serializes to. */
const CLOSED = "";

/**
 * Dismisses a notification by id and keeps it closed while a source still carries it: the toaster
 * re-reads the shared prop and the inline bag on every answer, so forgetting it at once would toast
 * it again. Once a list arrives without it, `forgetClosedNotifications` forgets it, so an identical
 * re-send after that shows.
 *
 * An id not on screen is a silent no-op, as in v5: a toast that auto-dismissed first is the
 * ordinary case.
 */
export function closeNotification(id: string): void {
    toast.dismiss(id);
    seen.set(id, CLOSED);
}

/** Forgets every closed notification the current list no longer carries. */
export function forgetClosedNotifications(present: ReadonlySet<string>): void {
    for (const [id, signature] of seen) {
        if (signature === CLOSED && !present.has(id)) {
            seen.delete(id);
        }
    }
}

/** Test teardown only; never called in the normal render path. */
export function resetNotificationBookkeeping(): void {
    seen.clear();
}
