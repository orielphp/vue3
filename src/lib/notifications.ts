import { toast } from "vue-sonner";

/**
 * The notification bookkeeping OrielToaster keeps, extracted so that something
 * other than the toaster can reach it (ADR-0065 D3).
 *
 * It lived inside `OrielToaster.vue`'s `<script setup>`, which cannot export, and
 * the close-notification effect is consumed in the effects host rather than in
 * the toaster. Closing a toast is two operations, not one, and the second is why
 * this had to move rather than the host simply calling `toast.dismiss` itself.
 */

/**
 * Id to payload signature, for the ADR-0035 N1b semantics: a repeat of an id
 * whose payload DIFFERS re-publishes and vue-sonner updates that toast in place,
 * while an IDENTICAL repeat is skipped so a resurfaced prop or a re-render cannot
 * restart a toast's dismissal timer.
 *
 * One map serves both delivery paths, the shared Inertia prop and the ADR-0033 D4
 * inline bag, which is what keeps the semantics identical whichever carried the
 * payload.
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
 * Dismisses a notification by id and FORGETS it, which is the half that is easy
 * to miss and impossible to notice later.
 *
 * Dismissing alone would leave the signature behind, so re-sending the identical
 * notification afterwards would match `seen` and be skipped, and that toast could
 * never come back for the life of the page. Closing a notification has to undo
 * the record of it as well as the render of it.
 *
 * An id that is not on screen is a silent no-op, matching v5, whose
 * `Notifications::removeNotification()` opens with a `has($id)` guard, and
 * matching closeModal's own idempotence. A toast that auto-dismissed before the
 * handler ran is the ordinary case rather than an error, so this warns about
 * nothing: `toast.dismiss` ignores an unknown id and `Map.delete` ignores an
 * absent key, which makes the tolerance structural rather than a branch.
 */
export function closeNotification(id: string): void {
    toast.dismiss(id);
    seen.delete(id);
}

/** Test teardown only; never called in the normal render path. */
export function resetNotificationBookkeeping(): void {
    seen.clear();
}
