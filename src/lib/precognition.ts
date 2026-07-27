import { classifyFailure, type NonVisitFailure } from "@/lib/nonVisit";

/**
 * ADR-0035 Part B applied to the one Oriel request that does NOT go through the
 * non-visit seam: a Precognition validate-only call.
 *
 * Why it needs its own module. `form.validate()` returns the FORM, not the
 * promise (`@inertiajs/vue3` 3.6.1, `useForm.withPrecognition`), and the
 * precognition validator's own catch re-throws everything that is not a
 * cancellation and not a 422 (`laravel-precognition` 2.0.0,
 * `validator.js` the debounced validator's `.catch`). Nothing holds the derived
 * promise, so every `live()` blur and every wizard step gate has been leaving an
 * unhandled rejection behind on any other status. ADR-0041 recorded that as an
 * inherited property; this closes it.
 *
 * Why an unhandled-rejection listener rather than a status handler. The
 * precognition client routes exactly six statuses to a config callback (401,
 * 403, 404, 409, 422, 423) and rejects on everything else with no hook to catch
 * it, so 419, 429, and a dead network are structurally unreachable from the call
 * site. The guard is armed by the client's own `onStart` and disarmed by its
 * `onFinish`, both of which fire exactly once per REAL request (a debounced-away
 * call produces neither), so the window is the request and nothing wider.
 *
 * What the classification can and cannot see, recorded rather than glossed. The
 * precognition client asserts the `Precognition` response header before it looks
 * at the status (`client.js`, `validatePrecognitionResponse`), and Laravel sets
 * that header in `HandlePrecognitiveRequests` by tapping the response on the way
 * back out. A failure rendered INSIDE that middleware therefore keeps its status
 * (a 422 from the FormRequest, a 429 from route-level `throttle`, a 500), and a
 * failure rendered OUTSIDE it does not: the header is missing, the client throws
 * a plain Error naming the missing middleware, and the real status is gone
 * before any caller can read it. The archetype is a 419, because CSRF is group
 * middleware and therefore always outer. Those land as `fatal`, which ADR-0035
 * already defines as the quiet case, and the wizard's own `unavailable` message
 * covers the one surface where silence would strand the reader.
 */

/** What a caller does with a classified failure. Toasting is the caller's call. */
export type PrecognitionReporter = (failure: NonVisitFailure) => void;

/** Requests in flight. Exact, because onStart and onFinish are one-to-one with them. */
let armed = 0;

let reporter: PrecognitionReporter | undefined;

let listening = false;

/**
 * Whether a rejection is one of ours. Armed alone is not enough: an unrelated
 * rejection during the same window must still reach the console, so the reason
 * has to look like something the precognition transport produces — a response
 * carrying a status, its own "not a Precognition response" assertion, or a
 * transport error with no response at all (the offline case).
 */
function isPrecognitionRejection(reason: unknown): boolean {
    if (armed === 0) {
        return false;
    }

    const response = (reason as { response?: { status?: unknown } } | null)?.response;

    if (typeof response === "object" && response !== null && typeof response.status === "number") {
        return true;
    }

    return reason instanceof Error;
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
