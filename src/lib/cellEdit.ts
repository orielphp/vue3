import type { InlineBag } from "@/lib/inlineBag";
import { type NonVisitMethod, sendJson } from "@/lib/nonVisit";

/**
 * A non-navigating cell edit. A visit would re-run the table query for every toggled switch, so
 * the edit posts on its own and the server answers with just the re-serialized cell. The rest of
 * the table is not refreshed: a derived column or an `updated_at` stays stale until the next
 * navigation.
 *
 * The endpoint answers 200 with `{ cell, oriel? }`, the column's re-serialized cell, or 422 with
 * `{ message, errors, oriel? }`, the standard Laravel validation bag. The optional `oriel` bag
 * carries notifications and effects inline, since there is no Inertia response for the shared prop
 * to ride on.
 *
 * The request goes through Inertia's own HTTP client, so it carries the credentials a visit
 * carries (the XSRF-TOKEN cookie sent as X-XSRF-TOKEN, plus X-Requested-With), and a host that
 * reconfigures the client reconfigures this too. Laravel never reads the cookie itself, and
 * neither Pest layer can see a CSRF failure, because CSRF is skipped in the testing environment.
 */

export interface OrielCellEditResponse {
    ok: boolean;
    /** The column's re-serialized cell, authoritative over the optimistic value. */
    cell?: unknown;
    /** The first validation message for this column, when the edit was rejected. */
    error?: string;
    /** The inline notifications/effects bag. */
    oriel?: OrielInlineBag;
    /** True when the request itself failed (network, 500), as opposed to a 422. */
    fatal?: boolean;
    /**
     * True on a 401 or 419: the session or its token expired. Not a validation failure, and not
     * fixable by retrying, so the caller treats it separately.
     */
    expired?: boolean;
    /**
     * True on a 429. The cell rolls back like any other failure, but the reader is told to wait
     * rather than that the value was wrong.
     */
    throttled?: boolean;
    /** Retry-After in milliseconds, when the server sent one with a 429. */
    retryAfter?: number;
}

/** The bag shape is owned by lib/inlineBag, which also owns its delivery. */
export type OrielInlineBag = InlineBag;

/** The request body: the record, the column, and the value. */
export interface OrielCellEditPayload {
    key: string;
    column: string;
    value: unknown;
}

/** Anything the wire names that Inertia's client does not accept posts. */
const METHODS: readonly string[] = ["get", "post", "put", "patch", "delete"];

function toMethod(method: string): NonVisitMethod {
    const candidate = method.toLowerCase();

    return METHODS.includes(candidate) ? (candidate as NonVisitMethod) : "post";
}

/**
 * Substitutes the {key} placeholder in an edit endpoint, as a row action's url is substituted. An
 * endpoint with no placeholder is valid too: the record key rides in the body.
 */
export function resolveCellEditUrl(url: string, key: string): string {
    return url.replaceAll("{key}", encodeURIComponent(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/** The inline bag, when the response carried one. */
function bagOf(body: unknown): OrielInlineBag | undefined {
    return isRecord(body) && isRecord(body.oriel) ? (body.oriel as OrielInlineBag) : undefined;
}

/**
 * Pulls the first validation message for this column out of Laravel's error bag, falling back to
 * the bag's top-level message. The server validates under the column name, so the error lands on
 * the right cell with no mapping layer.
 */
function firstError(body: unknown, column: string): string | undefined {
    if (!isRecord(body)) {
        return undefined;
    }

    const errors = body.errors;

    if (isRecord(errors)) {
        for (const candidate of [column, "column", ...Object.keys(errors)]) {
            const entry = errors[candidate];

            if (typeof entry === "string") {
                return entry;
            }

            if (Array.isArray(entry) && typeof entry[0] === "string") {
                return entry[0];
            }
        }
    }

    return typeof body.message === "string" ? body.message : undefined;
}

/**
 * Posts one committed cell edit. Never navigates, never throws: a rejected
 * edit and a dead network both come back as a resolved response with ok false,
 * because the caller's job in either case is to roll the cell back and say so.
 */
export async function postCellEdit(
    url: string,
    method: string,
    payload: OrielCellEditPayload,
    signal?: AbortSignal,
): Promise<OrielCellEditResponse> {
    // Through the shared non-visit seam, which owns the transport and the one failure
    // classification every non-visit call agrees on.
    const result = await sendJson(toMethod(method), resolveCellEditUrl(url, payload.key), payload, signal);

    if (result.ok) {
        const body = result.data;

        return {
            ok: true,
            cell: isRecord(body) && "cell" in body ? body.cell : undefined,
            oriel: bagOf(body),
        };
    }

    const { failure } = result;

    if (failure.kind === "offline") {
        // No response at all: the network died, or the request aborted.
        return { ok: false, fatal: true };
    }

    return {
        ok: false,
        error: firstError(failure.body, payload.column),
        oriel: bagOf(failure.body),
        // Anything but a 422 rolls the cell back without a message beside the
        // field: only a validation failure has one worth showing there.
        fatal: failure.kind !== "validation",
        expired: failure.kind === "expired",
        throttled: failure.kind === "throttled",
        retryAfter: failure.retryAfter,
    };
}

// Delivery of the bag lives in lib/inlineBag (pushInlineBag), so this stays a pure
// request/response function.
