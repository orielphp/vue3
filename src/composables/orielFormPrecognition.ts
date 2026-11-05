import { ref } from "vue";
import { toast } from "vue-sonner";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { precognitionGuard } from "@/lib/precognition";

/**
 * A form's Precognition bookkeeping: the count of validates in flight, the guard each one carries,
 * the toast for a failed one, and the callbacks that run before any request that can return the
 * form's error keys. Called in setup, where orielErrorMessages() can read the page props.
 */
export function useOrielFormPrecognition() {
    /**
     * This form's Precognition validates on the server, counted off each request's
     * own start and finish. `form.validating` cannot be trusted for it: the validator
     * aborts a validate in flight when the debounced one leaves, and the aborted
     * request's `finally` clears `validating` while the new one is still in flight.
     */
    const validatesInFlight = ref(0);

    function countedGuard(): { onStart: () => void; onFinish: () => void } {
        const guard = precognitionGuard(reportPrecognitionFailure);

        return {
            onStart: () => {
                guard.onStart();
                validatesInFlight.value += 1;
            },
            onFinish: () => {
                guard.onFinish();
                validatesInFlight.value = Math.max(0, validatesInFlight.value - 1);
            },
        };
    }

    // Resolved once in setup because orielErrorMessages() reads the page props
    // and cannot run from a callback.
    const failureMessages = orielErrorMessages();

    // A precognitive failure speaks exactly what the three non-visit surfaces speak:
    // a toast for the two a reader can act on, silence for a 500 and for a dead
    // network, and never a retry.
    function reportPrecognitionFailure(failure: Parameters<typeof messageFor>[0]): void {
        const message = messageFor(failure, failureMessages);

        if (message !== undefined) {
            toast.error(message);
        }
    }

    /**
     * Callbacks a compound field registered to run at the last moment before a
     * request leaves. A repeater snapshots the order its items are in here, since
     * the server keys each per-item error by the index it received and the reader
     * is free to reorder afterwards.
     */
    const beforeSubmit: Array<() => void> = [];

    /**
     * Runs before any request that can come back carrying this form's error keys,
     * not only the final submit: a Precognition round trip returns those keys too,
     * so an index-keyed error is unroutable without the repeater's snapshot.
     */
    function runBeforeSubmit(): void {
        for (const callback of beforeSubmit) {
            callback();
        }
    }

    return { validatesInFlight, countedGuard, failureMessages, beforeSubmit, runBeforeSubmit };
}
