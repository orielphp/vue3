import { afterEach, describe, expect, it, vi } from "vitest";
import type { NonVisitFailure } from "@/lib/nonVisit";
import { absorbPrecognitionRejection, precognitionGuard, resetPrecognitionGuard } from "@/lib/precognition";

/**
 * The shared failure classification on the precognitive validate call. `form.validate()` returns
 * the form rather than the promise, and the precognition validator re-throws every status but a
 * cancellation and a 422, so without the guard every `live()` blur and wizard step gate would
 * leave an unhandled rejection. These pin what the client does with each status, not any DOM.
 */

/** The shape Inertia's HTTP client rejects with: an error carrying the response. */
function rejection(status: number, headers: Record<string, string> = {}): unknown {
    return { response: { status, data: "{}", headers } };
}

/**
 * What the precognition client throws when the response carries no
 * `Precognition` header: a plain Error, with the real status already gone. The
 * archetype is a 419, because CSRF is group middleware and therefore always
 * outer to the route's precognition middleware.
 */
function headerlessRejection(): unknown {
    return new Error("Did not receive a Precognition response. Ensure you have the Precognition middleware in place for the route.");
}

function fakeEvent(reason: unknown): PromiseRejectionEvent & { defaultPrevented: boolean } {
    const event = {
        reason,
        defaultPrevented: false,
        preventDefault(): void {
            event.defaultPrevented = true;
        },
    };

    return event as unknown as PromiseRejectionEvent & { defaultPrevented: boolean };
}

function arm(report: (failure: NonVisitFailure) => void): { onStart: () => void; onFinish: () => void } {
    const guard = precognitionGuard(report);
    guard.onStart();

    return guard;
}

afterEach(() => {
    resetPrecognitionGuard();
    vi.useRealTimers();
});

describe("the precognition guard", () => {
    it("leaves a rejection alone when no validate is in flight", () => {
        const report = vi.fn();
        const event = fakeEvent(rejection(500));

        expect(absorbPrecognitionRejection(event)).toBeUndefined();
        expect(event.defaultPrevented).toBe(false);
        expect(report).not.toHaveBeenCalled();
    });

    it.each([
        [401, "expired"],
        [429, "throttled"],
        [403, "forbidden"],
        [500, "fatal"],
    ])("absorbs a %i and classifies it as %s", (status, kind) => {
        const report = vi.fn();
        arm(report);

        const event = fakeEvent(rejection(status as number));

        expect(absorbPrecognitionRejection(event)?.kind).toBe(kind);
        // Absorbed means the rejection never reaches the console: this assertion
        // IS the "nothing floats" contract.
        expect(event.defaultPrevented).toBe(true);
        expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind, status }));
    });

    it("classifies a dead network as offline and stays quiet about it", () => {
        const report = vi.fn();
        arm(report);

        const event = fakeEvent(new TypeError("Failed to fetch"));

        expect(absorbPrecognitionRejection(event)?.kind).toBe("offline");
        expect(event.defaultPrevented).toBe(true);
    });

    // R5-04: armed is not enough, the reason must be what the transport produces.
    it("leaves an unrelated error thrown while a validate is in flight for the console", () => {
        arm(vi.fn());

        for (const unrelated of [new TypeError("Cannot read properties of undefined (reading 'x')"), new Error("a host component failed"), new RangeError("Invalid array length")]) {
            const event = fakeEvent(unrelated);

            expect(absorbPrecognitionRejection(event)).toBeUndefined();
            expect(event.defaultPrevented).toBe(false);
        }
    });

    it("absorbs the client's own network error, as the positive control", () => {
        arm(vi.fn());

        const network = Object.assign(new Error("Network error"), { name: "HttpNetworkError" });
        const event = fakeEvent(network);

        expect(absorbPrecognitionRejection(event)?.kind).toBe("offline");
        expect(event.defaultPrevented).toBe(true);
    });

    it("reads Retry-After off a 429, so the throttle answer carries its wait", () => {
        const report = vi.fn();
        arm(report);

        absorbPrecognitionRejection(fakeEvent(rejection(429, { "retry-after": "30" })));

        expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: "throttled", retryAfter: 30_000 }));
    });

    it("classifies a headerless response as offline, the client having destroyed its status", () => {
        // A 419 arrives as a plain Error, because the precognition client asserts the response
        // header before the status and Laravel sets that header only on a response that flowed
        // back through the precognition middleware. Quiet, as fatal is, and the wizard's
        // `unavailable` message covers the surface where silence would strand a reader.
        const report = vi.fn();
        arm(report);

        const event = fakeEvent(headerlessRejection());

        expect(absorbPrecognitionRejection(event)?.kind).toBe("offline");
        expect(event.defaultPrevented).toBe(true);
    });

    it("disarms after the request finishes, one macrotask later", () => {
        vi.useFakeTimers();

        const report = vi.fn();
        const guard = arm(report);

        guard.onFinish();

        // Still armed inside the same task: the rejection is delivered after the
        // microtask queue drains, which is strictly after onFinish runs in the
        // promise's finally.
        expect(absorbPrecognitionRejection(fakeEvent(rejection(500)))).toBeDefined();

        vi.advanceTimersByTime(1);

        expect(absorbPrecognitionRejection(fakeEvent(rejection(500)))).toBeUndefined();
    });

    it("stays armed while a second request is still in flight", () => {
        vi.useFakeTimers();

        const report = vi.fn();
        const first = arm(report);
        arm(report);

        first.onFinish();
        vi.advanceTimersByTime(1);

        expect(absorbPrecognitionRejection(fakeEvent(rejection(500)))).toBeDefined();
    });

    it("never retries, at any status", () => {
        const report = vi.fn();
        arm(report);

        absorbPrecognitionRejection(fakeEvent(rejection(429)));

        // The guard classifies and reports. It owns no transport, so nothing here could re-issue
        // the request: nothing auto-retries, by construction.
        expect(report).toHaveBeenCalledTimes(1);
    });
});
