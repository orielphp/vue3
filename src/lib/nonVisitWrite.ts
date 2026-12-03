import type { InlineBag } from "@/lib/inlineBag";
import type { NonVisitFailureKind, NonVisitMethod, NonVisitResult } from "@/lib/nonVisit";

/**
 * The one decoder for a write that navigates nowhere: the cell edit, the record reorder and the
 * form save. Core answers each with the same four outcomes (200, 422, 403, anything else) and an
 * inline `oriel` bag that carries the toast, so the three callers read one shape.
 *
 * A 500, any other status and a dead network set none of the flags: nothing the caller can say.
 * Only a 422 supplies an error message. A 500's `message` is the exception text under APP_DEBUG,
 * so no other status contributes one; what the reader is told comes from the `oriel` bag, or from
 * the caller's own string for the kind.
 */
export interface WriteResponse {
    ok: boolean;
    /** The answer's body on success. */
    data?: Record<string, unknown>;
    /** The 422's first message: under one of the primary keys, else any key, else the bag's own. */
    error?: string;
    /** The 422's `errors` bag, one message per key. */
    errors?: Record<string, string>;
    oriel?: InlineBag;
    /** 401 or 419: the session or its token expired, so the application never saw the write. */
    expired: boolean;
    /** 429: refused for asking too often. */
    throttled: boolean;
    /** 403: the application refused who was asking. */
    forbidden: boolean;
    /** Retry-After in milliseconds, when the server sent one. */
    retryAfter?: number;
    /** The failed answer's status; absent on success and on a dead network. */
    status?: number;
}

/** Core allows only these three for a write endpoint; anything else posts. */
export function toWriteMethod(method: string): NonVisitMethod {
    const candidate = method.toLowerCase();

    return candidate === "put" || candidate === "patch" ? candidate : "post";
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstMessage(value: unknown): string | undefined {
    if (typeof value === "string") {
        return value;
    }

    return Array.isArray(value) && typeof value[0] === "string" ? value[0] : undefined;
}

/** `errors` flattened to one message per key, which is what a form's error surface holds. */
function flatten(errors: unknown): Record<string, string> | undefined {
    if (!isRecord(errors)) {
        return undefined;
    }

    const flat: Record<string, string> = {};

    for (const [key, value] of Object.entries(errors)) {
        const message = firstMessage(value);

        if (message !== undefined) {
            flat[key] = message;
        }
    }

    return Object.keys(flat).length > 0 ? flat : undefined;
}

export function decodeWrite(result: NonVisitResult, primaryErrorKeys: readonly string[] = []): WriteResponse {
    if (result.ok) {
        return {
            ok: true,
            data: isRecord(result.data) ? result.data : undefined,
            oriel: bagOf(result.data),
            expired: false,
            throttled: false,
            forbidden: false,
        };
    }

    const { failure } = result;
    const validation = failure.kind === "validation";
    const errors = validation && isRecord(failure.body) ? flatten(failure.body.errors) : undefined;
    const message = validation && isRecord(failure.body) && typeof failure.body.message === "string" ? failure.body.message : undefined;

    return {
        ok: false,
        error: errors === undefined ? message : (primaryErrorKeys.map((key) => errors[key]).find((entry) => entry !== undefined) ?? Object.values(errors)[0]),
        errors,
        oriel: bagOf(failure.body),
        expired: failure.kind === "expired",
        throttled: failure.kind === "throttled",
        forbidden: failure.kind === "forbidden",
        retryAfter: failure.retryAfter,
        status: failure.status,
    };
}

function bagOf(body: unknown): InlineBag | undefined {
    return isRecord(body) && isRecord(body.oriel) ? (body.oriel as InlineBag) : undefined;
}

/** The kind a refused write speaks through (see messageFor); a 500 and a dead network are `fatal`, the silent one. */
export function failureKindOf(response: WriteResponse): NonVisitFailureKind {
    if (response.expired) {
        return "expired";
    }

    if (response.throttled) {
        return "throttled";
    }

    return response.forbidden ? "forbidden" : "fatal";
}
