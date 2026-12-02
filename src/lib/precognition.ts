import { classifyFailure, type NonVisitFailure } from "@/lib/nonVisit";

/**
 * The shared failure classification applied to the one Oriel request that does not go through the
 * non-visit seam: a Precognition validate-only call.
 *
 * `form.validate()` returns the form, not the promise, and the precognition validator re-throws
 * everything that is neither a cancellation nor a 422, so without this every `live()` blur and
 * wizard step gate would leave an unhandled rejection on any other status.
 *
 * An unhandled-rejection listener rather than a status handler, because the precognition client
 * routes only six statuses (401, 403, 404, 409, 422, 423) to a callback and rejects on the rest
 * with no hook, so 419, 429 and a dead network are unreachable from the call site. The guard is
 * armed by the client's `onStart` and disarmed by its `onFinish`, which fire once per real
 * request, so the window is the request.
 *
 * The client asserts the `Precognition` response header before reading the status, and Laravel
 * sets it in `HandlePrecognitiveRequests` on the way out. A failure rendered inside that
 * middleware keeps its status; one rendered outside it (a 419, since CSRF is outer group
 * middleware) loses it and lands as `offline`, with no response to classify. The wizard's own
 * `unavailable` message covers the one surface where silence would strand the reader.
 */

/** What a caller does with a classified failure. Toasting is the caller's call. */
export type PrecognitionReporter = (failure: NonVisitFailure) => void;

/** The precognition client's own assertion when the response carries no Precognition header. */
const NOT_PRECOGNITION = "Did not receive a Precognition response";

/** Requests in flight. Exact, because onStart and onFinish are one-to-one with them. */
let armed = 0;

let reporter: PrecognitionReporter | undefined;

let listening = false;

/**
 * Whether a rejection is one of ours. Being armed is not enough: an unrelated rejection in the
 * same window must still reach the console, so the reason must look like something the
 * precognition transport produces (a response with a status, its own "not a Precognition response"
 * assertion, or a transport error with no response).
 */
function isPrecognitionRejection(reason: unknown): boolean {
    if (armed === 0) {
        return false;
    }

    const response = (reason as { response?: { status?: unknown } } | null)?.response;

    if (typeof response === "object" && response !== null && typeof response.status === "number") {
        return true;
    }

    // No response: a network failure (Inertia's own error, or a fetch client's TypeError) or the
    // client's header assertion. Anything else is a host's own rejection and is left alone.
    if (!(reason instanceof Error)) {
        return false;
    }

    return (
        reason.name === "HttpNetworkError" ||
        reason.message.startsWith(NOT_PRECOGNITION) ||
        (reason instanceof TypeError && /fetch|load failed|network/i.test(reason.message))
    );
}

/**
 * The listener body, exported so the contract is unit-testable without asking a
 * headless DOM to schedule a real unhandled rejection. Returns the failure it
 * absorbed, or undefined when it left the rejection alone.
 */
export function absorbPrecognitionRejection(event: PromiseRejectionEvent): NonVisitFailure | undefined {
    if (!isPrecognitionRejection(event.reason)) {
        return undefined;
    }

    event.preventDefault();

    const failure = classifyFailure(event.reason);

    reporter?.(failure);

    return failure;
}

function listen(): void {
    if (listening || typeof window === "undefined") {
        return;
    }

    window.addEventListener("unhandledrejection", absorbPrecognitionRejection);
    listening = true;
}

/**
 * The config fragment every `validate()` call carries. `onStart` and `onFinish`
 * are the precognition client's own hooks, wrapped rather than replaced: a
 * caller that needs its own `onFinish` (the wizard's third-outcome detection)
 * composes with this rather than around it.
 */
export function precognitionGuard(report: PrecognitionReporter): {
    onStart: () => void;
    onFinish: () => void;
} {
    return {
        onStart: () => {
            listen();
            reporter = report;
            armed += 1;
        },
        onFinish: () => {
            // The rejection is delivered after the microtask queue drains, which
            // is strictly after `onFinish` runs in the promise's `finally`. A
            // macrotask hop is what keeps the guard alive long enough to see it.
            setTimeout(() => {
                armed = Math.max(0, armed - 1);
            }, 0);
        },
    };
}

/** Test seam: forget everything this module remembers between cases. */
export function resetPrecognitionGuard(): void {
    armed = 0;
    reporter = undefined;
}
