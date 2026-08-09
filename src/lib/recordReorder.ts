import type { InlineBag } from "@/lib/inlineBag";
import { type NonVisitMethod, sendJson } from "@/lib/nonVisit";

/**
 * The ADR-0055 D4 reorder claim: Oriel's SECOND non-navigating mutating request,
 * after the ADR-0033 cell edit whose shape it copies exactly.
 *
 * WHY IT DOES NOT NAVIGATE. A reorder that visited would re-run the table query,
 * re-serialize every row, and hand the reader back rows they can already see in
 * the order they just put them in. The claim posts on its own, the server answers
 * with nothing but its inline bag, and the client keeps the order it optimistically
 * applied.
 *
 * THE PAYLOAD IS THE FEATURE: the FULL ordered list of the keys the reader saw.
 * It is the only shape a stateless server can accept, because there is no
 * component holding what the reader was looking at, so "moved key X to position
 * N" would need the server to reconstruct the order that gave N its meaning. It
 * is also the only shape that can express a multi-row move. v5 sends this list
 * too, plus a `$draggedRecordKey` its own server never reads; that second
 * argument is not reproduced.
 *
 * It rides the shared seam (lib/nonVisit) like every other non-visit call, so it
 * carries the credentials a visit carries. That matters more here than anywhere:
 * the cell edit shipped green while 419ing on every real click because it read a
 * meta tag Laravel never checks, and neither Pest layer could see it, since both
 * run inside the CSRF middleware's testing exemption.
 *
 * The request URL keeps whatever query string the caller passed. That is
 * deliberate and load bearing: the table's own filter, search and namespace state
 * lives there, and `Table::validateReorder()` resolves the scope a claim is
 * checked against out of exactly those parameters. Strip them and every filtered
 * reorder becomes an out-of-scope refusal.
 */

export interface OrielRecordReorderResponse {
    ok: boolean;
    /** The first validation message, when the claim was refused with a 422. */
    error?: string;
    /** The inline notifications/effects bag (ADR-0033 D4). */
    oriel?: InlineBag;
    /** True when the request itself failed (network, 500), as opposed to a 422. */
    fatal?: boolean;
    /** True on a 401 or 419: the claim never reached the application. */
    expired?: boolean;
    /** True on a 429: refused for asking too often (ADR-0035 Part B). */
    throttled?: boolean;
    /** Retry-After in milliseconds, when the server sent one with a 429. */
    retryAfter?: number;
}

/** The ADR-0055 D4 request body, and the whole of it. */
export interface OrielRecordReorderPayload {
    keys: string[];
}

const METHODS: readonly string[] = ["get", "post", "put", "patch", "delete"];

function toMethod(method: string): NonVisitMethod {
    const candidate = method.toLowerCase();

    return METHODS.includes(candidate) ? (candidate as NonVisitMethod) : "post";
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function bagOf(body: unknown): InlineBag | undefined {
    return isRecord(body) && isRecord(body.oriel) ? (body.oriel as InlineBag) : undefined;
}

/**
 * The first message out of Laravel's error bag. The boundary validates under the
 * `keys` key, so a refusal lands there; the other candidates are the ordinary
 * fallbacks a handler might use instead.
 */
function firstError(body: unknown): string | undefined {
    if (!isRecord(body)) {
        return undefined;
    }

    const errors = body.errors;

    if (isRecord(errors)) {
        for (const candidate of ["keys", ...Object.keys(errors)]) {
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
 * Posts one completed reorder. Never navigates, never throws: a refused claim and
 * a dead network both come back resolved with ok false, because the caller's job
 * in either case is to roll the rows back and say so.
 */
export async function postRecordReorder(
    url: string,
    method: string,
    payload: OrielRecordReorderPayload,
    signal?: AbortSignal,
): Promise<OrielRecordReorderResponse> {
    const result = await sendJson(toMethod(method), url, payload, signal);

    if (result.ok) {
        return { ok: true, oriel: bagOf(result.data) };
    }

    const { failure } = result;

    if (failure.kind === "offline") {
        return { ok: false, fatal: true };
    }

    return {
        ok: false,
        error: firstError(failure.body),
        oriel: bagOf(failure.body),
        fatal: failure.kind !== "validation",
        expired: failure.kind === "expired",
        throttled: failure.kind === "throttled",
        retryAfter: failure.retryAfter,
    };
}
