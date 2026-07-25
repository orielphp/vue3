import type { InlineBag } from "@/lib/inlineBag";

/**
 * The ADR-0033 D1 non-navigating mutating fetch: the project's first mutation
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
 * because a fetch produces no Inertia response for the shared prop to ride on.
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
}

/** The bag shape is owned by lib/inlineBag, which also owns its delivery. */
export type OrielInlineBag = InlineBag;

/** The ADR-0033 D2 request body: the record, the column, and the value. */
export interface OrielCellEditPayload {
    key: string;
    column: string;
    value: unknown;
}

/**
 * Reads Laravel's CSRF token from the conventional meta tag. Inertia's own
 * visits get this from axios' XSRF cookie handling; a bare fetch does not, so
 * the token is read here and sent explicitly. A host that ships no meta tag
 * relies on the cookie, which Laravel's VerifyCsrfToken also accepts.
 */
function csrfToken(): string | undefined {
    if (typeof document === "undefined") {
        return undefined;
    }

    return document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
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
    const token = csrfToken();

    let response: Response;

    try {
        response = await fetch(resolveCellEditUrl(url, payload.key), {
            method: method.toUpperCase(),
            credentials: "same-origin",
            signal,
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                "X-Requested-With": "XMLHttpRequest",
                ...(token ? { "X-CSRF-TOKEN": token } : {}),
            },
            body: JSON.stringify(payload),
        });
    } catch {
        return { ok: false, fatal: true };
    }

    let body: unknown;

    try {
        body = await response.json();
    } catch {
        body = undefined;
    }

    const oriel = isRecord(body) && isRecord(body.oriel) ? (body.oriel as OrielInlineBag) : undefined;

    if (!response.ok) {
        return {
            ok: false,
            error: firstError(body, payload.column),
            oriel,
            // A 419 (expired CSRF session) or a 5xx is not a validation
            // failure; the cell rolls back either way, but only a 422 has a
            // message worth showing beside the field.
            fatal: response.status !== 422,
        };
    }

    return {
        ok: true,
        cell: isRecord(body) && "cell" in body ? body.cell : undefined,
        oriel,
    };
}

// Delivery of the bag lives in lib/inlineBag (pushInlineBag), so the transport
// here stays a pure request/response function with no Vue state of its own.
