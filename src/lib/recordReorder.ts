import type { InlineBag } from "@/lib/inlineBag";
import { type NonVisitMethod, sendJson } from "@/lib/nonVisit";

/**
 * The non-navigating reorder claim, shaped like the cell edit. A visit would re-run the table
 * query to hand back rows the reader already sees in the order they just set, so the claim posts
 * on its own, the server answers with its inline bag only, and the client keeps its optimistic
 * order.
 *
 * The payload is the full ordered list of the keys the reader saw: a stateless server cannot
 * interpret "moved X to position N" without the order that gave N its meaning, and only a list can
 * express a multi-row move. v5 also sends a `$draggedRecordKey` its server never reads; that is
 * not reproduced.
 *
 * It rides the shared non-visit seam, so it carries a visit's credentials. The request URL keeps
 * the caller's query string: `Table::validateReorder()` resolves the claim's scope from the
 * filter, search and namespace parameters there, so stripping them would refuse every filtered
 * reorder.
 */

export interface OrielRecordReorderResponse {
    ok: boolean;
    /** The first validation message, when the claim was refused with a 422. */
    error?: string;
    /** The inline notifications/effects bag. */
    oriel?: InlineBag;
    /** True when the request itself failed (network, 500), as opposed to a 422. */
    fatal?: boolean;
    /** True on a 401 or 419: the claim never reached the application. */
    expired?: boolean;
    /** True on a 429: refused for asking too often. */
    throttled?: boolean;
    /** Retry-After in milliseconds, when the server sent one with a 429. */
    retryAfter?: number;
}

/** The request body, and the whole of it. */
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
