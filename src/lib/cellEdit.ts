import type { InlineBag } from "@/lib/inlineBag";
import { sendJson } from "@/lib/nonVisit";
import { decodeWrite, toWriteMethod, type WriteResponse } from "@/lib/nonVisitWrite";

/**
 * A non-navigating cell edit. A visit would re-run the table query for every toggled switch, so
 * the edit posts on its own and the server answers with just the re-serialized cell. The rest of
 * the table is not refreshed: a derived column or an `updated_at` stays stale until the next
 * navigation.
 *
 * The endpoint answers 200 with `{ cell, oriel? }`, the column's re-serialized cell, 422 with
 * `{ message, errors, oriel }`, the standard Laravel validation bag, or 403 with `{ message, oriel }`
 * (decoded by lib/nonVisitWrite, which every non-navigating write shares). The `oriel` bag carries
 * notifications and effects inline, since there is no Inertia response for the shared prop to ride
 * on.
 *
 * The request goes through Inertia's own HTTP client, so it carries the credentials a visit
 * carries (the XSRF-TOKEN cookie sent as X-XSRF-TOKEN, plus X-Requested-With), and a host that
 * reconfigures the client reconfigures this too. Laravel never reads the cookie itself, and
 * neither Pest layer can see a CSRF failure, because CSRF is skipped in the testing environment.
 */

export interface OrielCellEditResponse extends WriteResponse {
    /** The column's re-serialized cell, authoritative over the optimistic value. */
    cell?: unknown;
}

/** The bag shape is owned by lib/inlineBag, which also owns its delivery. */
export type OrielInlineBag = InlineBag;

export interface OrielCellEditPayload {
    key: string;
    column: string;
    value: unknown;
}

/**
 * Substitutes the {key} placeholder in an edit endpoint, as a row action's url is substituted. An
 * endpoint with no placeholder is valid too: the record key rides in the body.
 */
export function resolveCellEditUrl(url: string, key: string): string {
    return url.replaceAll("{key}", encodeURIComponent(key));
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
    // classification every non-visit call agrees on. The server validates under the column name,
    // so the error lands on the right cell with no mapping layer.
    const response = decodeWrite(
        await sendJson(toWriteMethod(method), resolveCellEditUrl(url, payload.key), payload, signal),
        [payload.column, "column"],
    );

    return { ...response, cell: response.data?.cell };
}

// Delivery of the bag lives in lib/inlineBag (pushInlineBag), so this stays a pure
// request/response function.
