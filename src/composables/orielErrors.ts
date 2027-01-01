import { usePage } from "@inertiajs/vue3";
import { toast } from "vue-sonner";
import { inlineBagOf, pushInlineBag } from "@/lib/inlineBag";
import type { NonVisitFailure } from "@/lib/nonVisit";
import { failureKindOf, type WriteResponse } from "@/lib/nonVisitWrite";
import { orielShared } from "@/lib/orielShared";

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
    failed: "Could not save your changes.",
} as const;

export interface OrielErrorMessages {
    expired: string;
    throttled: string;
    /**
     * A 403. A refusal is the one failure where the surface shows nothing (the value just goes
     * back), so it most needs saying.
     */
    forbidden: string;
    /** A write the application answered with a 4xx that is no refusal and no validation (a 404, a 409), or a visit that writes and got no answer. */
    failed: string;
}

export function orielErrorMessages(): OrielErrorMessages {
    // Read defensively: a component mounted outside an Inertia page (every unit test) has no page
    // object, and a host without published translations has no bag, so both fall through to
    // English rather than throwing on the way to a toast.
    const shared = orielShared(usePage() as { props?: Record<string, unknown> } | undefined);

    return {
        expired: shared?.errors?.expired ?? FALLBACKS.expired,
        throttled: shared?.errors?.throttled ?? FALLBACKS.throttled,
        forbidden: shared?.errors?.forbidden ?? FALLBACKS.forbidden,
        failed: shared?.errors?.failed ?? FALLBACKS.failed,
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

/**
 * What a write that navigates nowhere says when it failed, as the cell edit and the reorder say it:
 * an expired session always (the application never saw the write), else the server's own
 * notification alone when it sent one (a throttle included, D40), else the shared string for a
 * throttle or a refusal, and the generic failure for any other 4xx but a validation (a 404 is a
 * missing record by design, so it never says "not allowed"). A 500 and a dead network stay quiet.
 */
export function writeFailureMessage(response: WriteResponse, messages: OrielErrorMessages): string | undefined {
    const kind = failureKindOf(response);

    if (kind === "expired") {
        return messages.expired;
    }

    if ((response.oriel?.notifications?.length ?? 0) > 0) {
        return undefined;
    }

    if (kind === "throttled") {
        return messages.throttled;
    }

    if (kind === "forbidden") {
        return messages.forbidden;
    }

    const status = response.status ?? 0;

    return status >= 400 && status < 500 && status !== 422 ? messages.failed : undefined;
}

/**
 * What a cell edit or a record reorder says when its write failed: an expired session first (it
 * never reached the application), then nothing when the server sent its own toast (a throttle
 * included), then the throttle's wait, then the refusal string, else the caller's own
 * failure label with the 422's message as its description. A 500 and a dead network get the
 * failure label with no description: the exception text is never the reader's.
 */
export function speakWriteFailure(
    failure: { message?: string; spokenByServer: boolean; expired: boolean; throttled: boolean; forbidden: boolean },
    labels: { expired: string; failed: string },
): void {
    if (failure.expired) {
        toast.error(labels.expired);

        return;
    }

    if (failure.spokenByServer) {
        return;
    }

    const messages = orielErrorMessages();

    if (failure.throttled) {
        toast.error(messages.throttled);

        return;
    }

    if (failure.forbidden) {
        toast.error(messages.forbidden);

        return;
    }

    toast.error(labels.failed, { description: failure.message });
}

/**
 * onHttpException of a visit that writes (a drawn action's call, a form's submit). A refusal (403)
 * and a policy's own 404 or 409 say so in a toast and keep the page, any open modal and the form
 * as they were, in place of Inertia's error dialog: the shared forbidden string for a 403, the
 * generic failure for the others, and the server's own toast alone when the answer carries core's
 * bag. Every other status keeps the dialog, which is what an unexpected error (a 500) should look like.
 */
export function toastRefusedCall(response: { status: number; data: unknown }): false | undefined {
    if (response.status !== 403 && response.status !== 404 && response.status !== 409) {
        return undefined;
    }

    // Inertia parses a JSON body; an HTML error page stays a string and carries no bag.
    const bag = inlineBagOf(response.data);

    if ((bag?.notifications?.length ?? 0) > 0) {
        pushInlineBag(bag);
    } else {
        const messages = orielErrorMessages();

        toast.error(response.status === 403 ? messages.forbidden : messages.failed);
    }

    return false;
}

/**
 * onNetworkError of a visit that writes: the request never got an answer, so the generic failure says
 * so, and the page, any open modal and the form stay as they were to try again. Inertia hands this
 * callback every error of the visit, and one that is not the network's keeps its own course.
 */
export function toastUnsentCall(error: Error): false | undefined {
    if (error.name !== "HttpNetworkError") {
        return undefined;
    }

    toast.error(orielErrorMessages().failed);

    return false;
}
