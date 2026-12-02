import { describe, expect, it } from "vitest";
import type { NonVisitFailure, NonVisitResult } from "@/lib/nonVisit";
import { classifyStatus } from "@/lib/nonVisit";
import { decodeWrite, toWriteMethod } from "@/lib/nonVisitWrite";

// The one decoder behind the cell edit, the record reorder and the form save. Each row is one
// answer core can send, read the same way by all three callers.

function failure(status: number, body?: unknown, retryAfter?: number): NonVisitResult {
    const failure: NonVisitFailure = { kind: classifyStatus(status), status, body, retryAfter };

    return { ok: false, failure };
}

const bag = { notifications: [{ id: "n", title: "Could not save", status: "danger" }] };

describe("decodeWrite", () => {
    const flags = { expired: false, throttled: false, forbidden: false };

    it.each([
        ["200 reads the body", { ok: true, data: { cell: { value: 1 }, oriel: bag } }, "x", { ok: true, ...flags, oriel: bag, data: { cell: { value: 1 }, oriel: bag } }],
        ["422 reads the primary key's message", failure(422, { message: "m", errors: { done: ["Bad."], other: ["Other."] }, oriel: bag }), "done", { ok: false, ...flags, error: "Bad.", errors: { done: "Bad.", other: "Other." }, oriel: bag }],
        ["422 falls back to the first error", failure(422, { errors: { other: ["Other."] } }), "done", { ok: false, ...flags, error: "Other." }],
        ["422 without errors falls back to the message", failure(422, { message: "The given data was invalid." }), "done", { ok: false, ...flags, error: "The given data was invalid." }],
        ["403 is forbidden and delivers the bag but no message", failure(403, { message: "No.", oriel: bag }), "done", { ok: false, ...flags, forbidden: true, error: undefined, oriel: bag }],
        ["a bare 403 is forbidden", failure(403, { message: "This action is unauthorized." }), "done", { ok: false, ...flags, forbidden: true, error: undefined, oriel: undefined }],
        ["401 and 419 are expired", failure(419, { message: "CSRF token mismatch." }), "done", { ok: false, ...flags, expired: true, error: undefined }],
        ["429 is throttled and keeps Retry-After", failure(429, {}, 7000), "done", { ok: false, ...flags, throttled: true, retryAfter: 7000 }],
        ["a 500 carries no message, even the exception text of APP_DEBUG", failure(500, { message: "SQLSTATE[23000]: Integrity constraint violation" }), "done", { ok: false, ...flags, error: undefined, errors: undefined }],
        ["a 404 carries no message", failure(404, { message: "Not found." }), "done", { ok: false, ...flags, error: undefined }],
        ["a 500 keeps the bag it carries", failure(500, { oriel: bag }), "done", { ok: false, ...flags, oriel: bag }],
        ["a dead network sets no flag", { ok: false, failure: { kind: "offline" } }, "done", { ok: false, ...flags, error: undefined }],
        ["an unparseable body is not an error", failure(500, undefined), "done", { ok: false, ...flags, error: undefined, oriel: undefined }],
    ] as [string, NonVisitResult, string, Record<string, unknown>][])("%s", (_name, result, key, expected) => {
        expect(decodeWrite(result, [key, "column"])).toMatchObject(expected);
    });

    it("tries every primary key before any other", () => {
        const result = failure(422, { errors: { other: ["Other."], column: ["Not writable."] } });

        expect(decodeWrite(result, ["done", "column"]).error).toBe("Not writable.");
    });
});

describe("toWriteMethod", () => {
    it.each([["post", "post"], ["PUT", "put"], ["patch", "patch"], ["get", "post"], ["delete", "post"], ["", "post"]])("%s becomes %s", (given, expected) => {
        expect(toWriteMethod(given)).toBe(expected);
    });
});
