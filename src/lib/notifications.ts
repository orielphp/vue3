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
    if (seen.get(id) === signature) {
        return false;
    }

    seen.set(id, signature);

    return true;
}

/**
 * Dismisses a notification by id and forgets it. Dismissing alone would leave the signature
 * behind, so an identical re-send would be skipped and that toast could never come back.
 *
 * An id not on screen is a silent no-op, as in v5 (`Notifications::removeNotification()` guards
 * with `has($id)`): a toast that auto-dismissed first is the ordinary case. `toast.dismiss`
 * ignores an unknown id and `Map.delete` an absent key, so the tolerance needs no branch.
 */
export function closeNotification(id: string): void {
    toast.dismiss(id);
    seen.delete(id);
}

/** Test teardown only; never called in the normal render path. */
export function resetNotificationBookkeeping(): void {
    seen.clear();
}
