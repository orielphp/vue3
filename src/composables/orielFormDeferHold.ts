import { ref, watch, type ComputedRef, type Ref } from "vue";
import { answersFor } from "@/composables/orielConcealedErrors";
import type { OrielDeferredRegistry, OrielFollowUpVisit } from "@/composables/orielDeferred";

/**
 * The form's hold on a send until its withheld containers arrive, and the three watches that ask
 * for them again, settle the hold, and ask for a parked field's container when a refusal names it.
 * Called where this code stood, so the watches keep their place among the form's.
 */
export function useOrielFormDeferHold(state: {
    deferred: OrielDeferredRegistry | undefined;
    reloadScope: string[] | undefined;
    followUp: OrielFollowUpVisit | undefined;
    workInFlight: Ref<number>;
    withheldKeys: ComputedRef<Set<string>>;
    namesInside: Map<string, readonly string[]>;
    form: { errors: object };
    /** The submit path's handle for a send queued behind in-flight work, written here. */
    setDropQueued: (stop: (() => void) | null) => void;
}) {
    /**
     * The pre-arrival send, decided as a hold. A request carrying this form's
     * body (the submit or the non-navigating save) waits until every withheld
     * container inside the form has arrived, asking for any not yet asked, since
     * one below the fold or in a closed tab would otherwise never be. Sent early
     * it would post none of those fields, so the server's rules would fail a
     * required one the reader never saw. The server stays strict either way;
     * this only stops the client sending what it knows is incomplete.
     *
     * A follow-up that fails leaves the hold dropped with nothing sent, the
     * reader having seen Inertia's own error, and the next press asks again. One
     * that cannot be asked at all sends at once and lets the server answer.
     */
    const holding = ref(false);
    const heldSends = new Set<() => void>();
    // A submit pressed and not yet sent: held, queued behind a round trip, or on the page's lane.
    const submitQueued = ref(false);
    const askedInHold = new Set<string>();
    const unaskable = new Set<string>();

    function askWithheld(keys: Iterable<string>): boolean {
        let pending = false;

        for (const key of keys) {
            askedInHold.add(key);

            if (state.deferred !== undefined && state.reloadScope !== undefined && state.deferred.request(key, state.reloadScope, false, state.followUp)) {
                pending = true;
                unaskable.delete(key);
            } else {
                unaskable.add(key);
            }
        }

        return pending;
    }

    function release(send: boolean): void {
        const sends = [...heldSends];

        heldSends.clear();
        askedInHold.clear();
        unaskable.clear();
        holding.value = false;

        if (!send) {
            submitQueued.value = false;
        }

        if (send) {
            for (const run of sends) {
                run();
            }
        }
    }

    function sendWhenArrived(send: () => void): void {
        if (state.workInFlight.value > 0) {
            const stop = watch(state.workInFlight, (count) => {
                if (count === 0) {
                    stop();
                    state.setDropQueued(null);
                    sendWhenArrived(send);
                }
            });

            state.setDropQueued(stop);

            return;
        }

        if (state.withheldKeys.value.size === 0) {
            send();

            return;
        }

        heldSends.add(send);

        if (holding.value) {
            return;
        }

        holding.value = true;

        if (!askWithheld(state.withheldKeys.value)) {
            release(true);
        }
    }

    // Nothing more is coming for what is still withheld: a failure drops the hold
    // (the reader saw Inertia's error), and a key that could not be asked at all
    // sends, so the server answers. A cancelled key is still coming: the visit
    // that cancelled it fills it, or the next response asks again.
    function settleHold(): void {
        const now = [...state.withheldKeys.value];

        if (now.some((key) => state.deferred?.isWaiting(key) === true || state.deferred?.isOwed(key) === true)) {
            return;
        }

        release(now.every((key) => unaskable.has(key)));
    }

    // A response, after the render, so an arrival has already replaced its
    // placeholder. A section still withheld and owed is asked again, and so is one
    // this response revealed for the first time, a nested one among them.
    watch(
        [state.withheldKeys, () => state.deferred?.responses.value],
        () => {
            if (!holding.value) {
                return;
            }

            const now = [...state.withheldKeys.value];

            if (now.length === 0) {
                release(true);

                return;
            }

            askWithheld(now.filter((key) => state.deferred?.isOwed(key) === true || !askedInHold.has(key)));
            settleHold();
        },
        { flush: "post" },
    );

    // A follow-up that finished with no response: failed, or cancelled.
    watch(
        () => state.deferred?.settled.value,
        () => {
            if (holding.value && state.withheldKeys.value.size > 0) {
                settleHold();
            }
        },
        { flush: "post" },
    );

    // A refusal naming a parked field asks for its container at once, so the
    // message is drawn beside the field or its closed tab is marked, rather than
    // shown nowhere while a hidden panel waits for a viewport it never enters.
    watch(
        () => [state.withheldKeys.value, Object.keys(state.form.errors as Record<string, unknown>)] as const,
        ([keys, errorKeys]) => {
            const wanted = [...keys].filter(
                (key) =>
                    state.deferred?.isWaiting(key) !== true &&
                    (state.namesInside.get(key) ?? []).some((name) => errorKeys.some((errorKey) => answersFor(name, errorKey))),
            );

            for (const key of wanted) {
                if (state.deferred !== undefined && state.reloadScope !== undefined) {
                    state.deferred.request(key, state.reloadScope, false, state.followUp);
                }
            }
        },
        { flush: "post" },
    );

    return { holding, submitQueued, sendWhenArrived };
}
