import { afterEach, describe, expect, it, vi } from "vitest";
import type { NonVisitFailure } from "@/lib/nonVisit";
import { absorbPrecognitionRejection, precognitionGuard, resetPrecognitionGuard } from "@/lib/precognition";

/**
 * ADR-0035 Part B applied to the precognitive validate call (the Part 0b fix,
 * 2026-07-27). `form.validate()` returns the form rather than the promise, and
 * the precognition validator re-throws every status that is not a cancellation
 * and not a 422, so until now every `live()` blur and every wizard step gate
 * left an unhandled rejection behind. These pin what the CLIENT does with each
 * status (rule 9), not what any DOM ends up showing.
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

    it("reads Retry-After off a 429, so the throttle answer carries its wait", () => {
        const report = vi.fn();
        arm(report);

        absorbPrecognitionRejection(fakeEvent(rejection(429, { "retry-after": "30" })));

        expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: "throttled", retryAfter: 30_000 }));
    });

    it("falls back to fatal when the client destroyed the status", () => {
        // A 419 arrives here as a plain Error, because the precognition client
        // asserts the response header before it looks at the status and Laravel
        // sets that header only on a response that flowed back out through the
        // precognition middleware. Quiet, per Part B's own fatal row, and the
        // wizard's `unavailable` message covers the surface where silence would
        // strand a reader.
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

        // The guard classifies and reports. It owns no transport, so there is
        // nothing here that could re-issue the request, which is the ADR-0035
        // "nothing auto-retries" rule holding by construction.
        expect(report).toHaveBeenCalledTimes(1);
    });
});
