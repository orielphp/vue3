import { http } from "@inertiajs/vue3";
import type { InlineBag } from "@/lib/inlineBag";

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
     * True on a 419: the session or its token expired. Not a validation
     * failure, and not something retrying the edit can fix, so the caller
     * treats it separately (ADR-0033 amendment, T2).
     */
    expired?: boolean;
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
 * Inertia's client REJECTS on any status past 400, with an error carrying the
 * response. Duck-typed rather than instanceof-checked against core's
 * HttpResponseError: `@inertiajs/core` is a transitive dependency here, not a
 * declared peer, and the shape is the contract this needs.
 */
function responseOf(error: unknown): { status: number; data: string } | undefined {
    const response = (error as { response?: unknown } | null)?.response;

    if (typeof response !== "object" || response === null) {
        return undefined;
    }

    const { status, data } = response as { status?: unknown; data?: unknown };

    return typeof status === "number" ? { status, data: typeof data === "string" ? data : "" } : undefined;
}

function parse(data: string): unknown {
    try {
        return JSON.parse(data);
    } catch {
        return undefined;
    }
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

        body = parse(response.data);
    } catch (error) {
        const failed = responseOf(error);

        if (failed === undefined) {
            // No response at all: the network died, or the request aborted.
            return { ok: false, fatal: true };
        }

        const failedBody = parse(failed.data);

        return {
            ok: false,
            error: firstError(failedBody, payload.column),
            oriel: bagOf(failedBody),
            // A 419 (the session or its token expired) or a 5xx is not a
            // validation failure; the cell rolls back either way, but only a
            // 422 has a message worth showing beside the field, and only a 419
            // is worth telling the reader to reload for.
            fatal: failed.status !== 422,
            expired: failed.status === 419,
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
