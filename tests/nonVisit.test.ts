import { describe, expect, it } from "vitest";
import { classifyFailure, classifyStatus, retryAfterMs } from "@/lib/nonVisit";

/**
 * ADR-0035 Part B: the shared classification all three non-visit calls run
 * through. Before it, each call caught every failure into one branch, so an
 * expired session was indistinguishable from an empty result (the audit's
 * "swallow" finding). These tests pin the mapping itself; the per-surface
 * treatments are tested against their own components.
 */
function rejection(status: number, body: unknown = {}, headers: Record<string, string> = {}): unknown {
    return { response: { status, data: JSON.stringify(body), headers } };
}

describe("classifyStatus", () => {
    it.each([
        [422, "validation"],
        [401, "expired"],
        [419, "expired"],
        [429, "throttled"],
        [403, "forbidden"],
        [404, "fatal"],
        [500, "fatal"],
    ])("maps %i to %s", (status, kind) => {
        expect(classifyStatus(status as number)).toBe(kind);
    });

    it("treats 401 and 419 alike, because a read and a write expire differently", () => {
        // A GET through Inertia's client carries X-Requested-With, so Laravel
        // answers an unauthenticated read with a 401 JSON body rather than
        // redirecting to a login page; only a mutating call reaches the CSRF
        // middleware's 419. Both mean the same thing to the reader.
        expect(classifyStatus(401)).toBe(classifyStatus(419));
    });
});

describe("classifyFailure", () => {
    it("reports a dead network as offline, with no status", () => {
        const failure = classifyFailure(new Error("Network Error"));

        expect(failure.kind).toBe("offline");
        expect(failure.status).toBeUndefined();
    });

    it("carries the parsed body through for the validation path", () => {
        const failure = classifyFailure(rejection(422, { errors: { code: ["Too long."] } }));

        expect(failure.kind).toBe("validation");
        expect(failure.body).toEqual({ errors: { code: ["Too long."] } });
    });

    it("tolerates a non-JSON error body", () => {
        const failure = classifyFailure({ response: { status: 500, data: "<html>oops</html>", headers: {} } });

        expect(failure.kind).toBe("fatal");
        expect(failure.body).toBeUndefined();
    });

    it("reads Retry-After off a throttled response", () => {
        const failure = classifyFailure(rejection(429, { message: "Too Many Attempts." }, { "retry-after": "30" }));

        expect(failure.kind).toBe("throttled");
        expect(failure.retryAfter).toBe(30_000);
    });
});

describe("retryAfterMs", () => {
    it("reads the seconds form Laravel's throttle middleware sends", () => {
        expect(retryAfterMs({ "retry-after": "12" }, 0)).toBe(12_000);
    });

    it("reads the HTTP-date form a proxy may send instead", () => {
        const now = Date.parse("2026-07-25T12:00:00Z");

        expect(retryAfterMs({ "Retry-After": "Sat, 25 Jul 2026 12:00:45 GMT" }, now)).toBe(45_000);
    });

    it("never returns a negative wait for a date already past", () => {
        const now = Date.parse("2026-07-25T12:01:00Z");

        expect(retryAfterMs({ "retry-after": "Sat, 25 Jul 2026 12:00:00 GMT" }, now)).toBe(0);
    });

    it("treats an absent or unreadable header as absent rather than guessing", () => {
        expect(retryAfterMs({}, 0)).toBeUndefined();
        expect(retryAfterMs({ "retry-after": "" }, 0)).toBeUndefined();
        expect(retryAfterMs({ "retry-after": "soonish" }, 0)).toBeUndefined();
    });
});
