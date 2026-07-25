import { http } from "@inertiajs/vue3";
import type { InlineBag } from "@/lib/inlineBag";
import { classifyFailure, parseJson } from "@/lib/nonVisit";

/**
 * The ADR-0033 D1 non-navigating mutating request: the project's first mutation
 * that is not an Inertia visit.
 *
 * Why it exists. Every other Oriel mutation is a `router.visit`, and the
 * re-serialized envelope that comes back is the new truth. An inline cell edit
 * cannot afford that: toggling six switches would re-run the table query six
 * times. So the edit posts on its own, the server answers with just the one
 * re-serialized cell, and nothing navigates (D1(b), D4).
 *
 * What that costs, stated honestly: the rest of the table is not refreshed. A
 * column derived from the edited value, or an `updated_at`, goes stale until
 * the next real navigation. That is the accepted trade of D5, not an oversight.
 *
 * The endpoint is expected to answer:
 *   200 `{ cell, oriel? }`  — cell is the column's re-serialized cell value
 *   422 `{ message, errors, oriel? }` — the standard Laravel validation bag
 * and the optional `oriel` bag carries `{ notifications, effects }` inline,
 * because this produces no Inertia response for the shared prop to ride on.
 *
 * NOT NAVIGATING IS NOT THE SAME AS NOT BEING INERTIA (2026-07-25 amendment).
 * The request goes through Inertia's own HTTP client, the one every visit
 * uses, so it carries exactly the credentials a visit carries: the XSRF-TOKEN
 * cookie read, URL-decoded, and sent as X-XSRF-TOKEN, plus X-Requested-With.
 * A host that reconfigures the client (`http.setClient({ xsrfCookieName })`,
 * or an axios adapter) reconfigures this edit with it. The earlier bespoke
 * fetch read a `csrf-token` meta tag instead and believed Laravel would accept
 * the cookie on its own; Laravel reads `_token`, `X-CSRF-TOKEN`, or
 * `X-XSRF-TOKEN` and never the cookie, so on a host with no meta tag every
 * edit 419'd. Neither Pest layer could see it: both run in the testing
 * environment, where the CSRF middleware short-circuits before checking.
 */

export interface OrielCellEditResponse {
    ok: boolean;
    /** The column's re-serialized cell, authoritative over the optimistic value. */
    cell?: unknown;
    /** The first validation message for this column, when the edit was rejected. */
    error?: string;
    /** The inline notifications/effects bag (ADR-0033 D4). */
    oriel?: OrielInlineBag;
    /** True when the request itself failed (network, 500), as opposed to a 422. */
    fatal?: boolean;
    /**
     * True on a 401 or 419: the session or its token expired. Not a validation
     * failure, and not something retrying the edit can fix, so the caller
     * treats it separately (ADR-0033 amendment T2, widened to the shared
     * classification in ADR-0035 Part B).
     */
    expired?: boolean;
    /**
     * True on a 429: refused for asking too often (ADR-0035 Part B). The cell
     * rolls back like any other failure, but the reader is told to wait rather
     * than told the value was wrong.
     */
    throttled?: boolean;
    /** Retry-After in milliseconds, when the server sent one with a 429. */
    retryAfter?: number;
}

/** The bag shape is owned by lib/inlineBag, which also owns its delivery. */
export type OrielInlineBag = InlineBag;

/** The ADR-0033 D2 request body: the record, the column, and the value. */
export interface OrielCellEditPayload {
    key: string;
    column: string;
    value: unknown;
}

/** The verbs Inertia's client accepts; anything else on the wire posts. */
type CellEditMethod = "get" | "post" | "put" | "patch" | "delete";

const METHODS: readonly string[] = ["get", "post", "put", "patch", "delete"];

function toMethod(method: string): CellEditMethod {
    const candidate = method.toLowerCase();

    return METHODS.includes(candidate) ? (candidate as CellEditMethod) : "post";
}

/**
 * Substitutes the {key} placeholder in an edit endpoint, exactly as a row
 * action's url is substituted (ADR-0012 D4). An endpoint with no placeholder is
 * equally valid: the record key rides in the body regardless (D2a).
 */
export function resolveCellEditUrl(url: string, key: string): string {
    return url.replaceAll("{key}", encodeURIComponent(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/** The inline bag, when the response carried one (ADR-0033 D4). */
function bagOf(body: unknown): OrielInlineBag | undefined {
    return isRecord(body) && isRecord(body.oriel) ? (body.oriel as OrielInlineBag) : undefined;
}

/**
 * Pulls the first validation message for this column out of Laravel's error
 * bag, falling back to the bag's top-level message. The bag is keyed by the
 * column name because the server validates under that key (ADR-0033 D2b), so
 * an error lands on the right cell with no mapping layer, exactly as ADR-0005
 * arranged for form fields.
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
    let body: unknown;

    try {
        // The client stringifies an object body, sets its Content-Type, adds
        // X-Requested-With, and attaches the XSRF header from the cookie.
        const response = await http.getClient().request({
            method: toMethod(method),
            url: resolveCellEditUrl(url, payload.key),
            data: payload,
            headers: { Accept: "application/json" },
            signal,
        });

        body = parseJson(response.data);
    } catch (error) {
        // One shared classification for all three non-visit calls (ADR-0035
        // Part B), so an expired session cannot mean one thing here and another
        // in the prefill fetch.
        const failure = classifyFailure(error);

        if (failure.kind === "offline") {
            // No response at all: the network died, or the request aborted.
            return { ok: false, fatal: true };
        }

        return {
            ok: false,
            error: firstError(failure.body, payload.column),
            oriel: bagOf(failure.body),
            // Anything but a 422 rolls the cell back without a message beside
            // the field: only a validation failure has one worth showing there.
            fatal: failure.kind !== "validation",
            expired: failure.kind === "expired",
            throttled: failure.kind === "throttled",
            retryAfter: failure.retryAfter,
        };
    }

    return {
        ok: true,
        cell: isRecord(body) && "cell" in body ? body.cell : undefined,
        oriel: bagOf(body),
    };
}

// Delivery of the bag lives in lib/inlineBag (pushInlineBag), so the transport
// here stays a pure request/response function with no Vue state of its own.
