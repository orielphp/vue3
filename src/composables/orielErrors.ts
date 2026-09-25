import { usePage } from "@inertiajs/vue3";
import type { NonVisitFailure } from "@/lib/nonVisit";

/**
 * The localized messages a non-visit failure speaks. The prefill fetch, the options fetch and the
 * cell edit say the same thing about an expired session and a throttle, so the strings are shared
 * once in the `oriel` bag. English fallbacks keep this working in a host that has not published
 * the translations. The cell edit's expired message still rides the table's own translations as
 * `editExpired`, with identical wording.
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
     * A 403. A refusal is the one failure where the surface shows nothing (the value just goes
     * back), so it most needs saying.
     */
    forbidden: string;
}

export function orielErrorMessages(): OrielErrorMessages {
    // Read defensively: a component mounted outside an Inertia page (every unit test) has no page
    // object, and a host without published translations has no bag, so both fall through to
    // English rather than throwing on the way to a toast.
    const page = usePage() as { props?: { oriel?: unknown } } | undefined;
    const shared = page?.props?.oriel as { errors?: Partial<OrielErrorMessages> } | undefined;

    return {
        expired: shared?.errors?.expired ?? FALLBACKS.expired,
        throttled: shared?.errors?.throttled ?? FALLBACKS.throttled,
        forbidden: shared?.errors?.forbidden ?? FALLBACKS.forbidden,
    };
}

/**
 * The message for a failure, or undefined when the reader cannot act on it. A dead network and a
 * 500 stay quiet: the failed surface shows its own error state, and a toast per dropped request on
 * a flaky connection is noise.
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
