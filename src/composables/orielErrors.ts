import { usePage } from "@inertiajs/vue3";
import type { NonVisitFailure } from "@/lib/nonVisit";

/**
 * The localized messages a non-visit failure speaks (ADR-0035 Part B).
 *
 * One contract, three surfaces: the prefill fetch, the options fetch, and the
 * cell edit all say the same thing about an expired session and about being
 * throttled, so the strings are shared once in the `oriel` bag rather than
 * restated per surface. English fallbacks keep this working in a host that has
 * not published the translations, exactly as the table's own tr() helper does.
 *
 * The residue, recorded rather than hidden: the cell edit's expired message
 * predates this pair and still rides the table's own translations prop as
 * `editExpired`, because moving it would mutate a frozen fixture and break a
 * shipped translation key. The wording is identical.
 */
const FALLBACKS = {
    expired: "Your session has expired. Reload the page and try again.",
    throttled: "Too many requests. Wait a moment and try again.",
    forbidden: "You are not allowed to make that change.",
} as const;

export interface OrielErrorMessages {
    expired: string;
    throttled: string;
    /**
     * A 403 (ADR-0068). Added with the kind itself: a refusal is the one failure
     * where the surface shows the reader nothing, because the value simply goes
     * back to what it was, so it is the one that most needs saying out loud.
     */
    forbidden: string;
}

export function orielErrorMessages(): OrielErrorMessages {
    // Read defensively. A component mounted outside an Inertia page has no page
    // object at all (which is how every unit test mounts one), and a host that
    // has not published the translations has no bag, so both fall through to the
    // English defaults rather than throwing on the way to a toast.
    const page = usePage() as { props?: { oriel?: unknown } } | undefined;
    const shared = page?.props?.oriel as { errors?: Partial<OrielErrorMessages> } | undefined;

    return {
        expired: shared?.errors?.expired ?? FALLBACKS.expired,
        throttled: shared?.errors?.throttled ?? FALLBACKS.throttled,
        forbidden: shared?.errors?.forbidden ?? FALLBACKS.forbidden,
    };
}

/**
 * The message for a failure, or undefined when the failure is not one a reader
 * can act on. A dead network and a 500 stay quiet on purpose: the surface that
 * failed already shows its own error state, and a toast for every dropped
 * request during a flaky connection is noise, not information.
 */
export function messageFor(failure: NonVisitFailure, messages: OrielErrorMessages): string | undefined {
    if (failure.kind === "expired") {
        return messages.expired;
    }

    if (failure.kind === "throttled") {
        return messages.throttled;
    }

    if (failure.kind === "forbidden") {
        return messages.forbidden;
    }

    return undefined;
}
