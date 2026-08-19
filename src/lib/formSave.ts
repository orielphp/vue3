import type { InlineBag } from "@/lib/inlineBag";
import { type NonVisitMethod, sendJson } from "@/lib/nonVisit";

/**
 * The ADR-0068 non-navigating form save: Oriel's THIRD non-visit mutating
 * request, after the ADR-0033 cell edit and the ADR-0055 record reorder, and the
 * first one that is not about a table.
 *
 * It copies their shape on purpose, down to the module layout: the author
 * declares the endpoint with a `*Using(url)` setter, this module owns the
 * transport and the response contract, and the composable above it owns the
 * optimism and the rollback. A reader who has read `cellEdit.ts` has read this.
 *
 * WHAT IT SENDS IS WHAT A SUBMIT SENDS. That is the whole of D1 and the reason
 * this composes with `Form`'s posted state instead of competing with it: the body
 * is `form.data()` after the SAME transform the submit applies, so the selection
 * envelope, the opener's extras and the ADR-0048 rendered-field filter all apply
 * unchanged and one FormRequest validates both transports. There is no second
 * state model to keep in step, because there is no second state.
 *
 * The endpoint is expected to answer:
 *   200 `{ state?, oriel? }`  — `state` is values the SERVER decided, written back
 *                               into the form (an `updated_at`, a recomputed total)
 *   403 `{ message?, oriel? }` — the per-record authorization check refused
 *   422 `{ message, errors, oriel? }` — the standard Laravel validation bag
 *
 * `state` is the apply-button shape the audit's fourth consumer needs, where one
 * field is posted and the server answers a value into the page. It is deliberately
 * a PATCH of named values rather than a whole re-render: the client already holds
 * every other value, and a reader may have typed into another field while the
 * request was in flight, so re-asserting the whole state would discard those
 * keystrokes. That is the same reasoning, and the same resolution, as ADR-0048's
 * `reactiveWrites`.
 *
 * NOT NAVIGATING IS NOT THE SAME AS NOT BEING INERTIA. This goes through
 * `sendJson`, so through Inertia's own HTTP client, so it carries the XSRF-TOKEN
 * cookie as `X-XSRF-TOKEN` exactly as a visit does. The ADR-0033 amendment paid
 * for that lesson: a bespoke fetch reading a `csrf-token` meta tag 419'd on every
 * real click while both Pest layers passed, because Laravel's CSRF middleware
 * short-circuits under the testing environment.
 */

export interface OrielFormSaveResponse {
    ok: boolean;
    /** Values the server wrote back, applied over the named fields only. */
    state?: Record<string, unknown>;
    /** The validation bag, when the save was rejected with a 422. */
    errors?: Record<string, string>;
    /** The inline notifications/effects bag (ADR-0033 D4). */
    oriel?: InlineBag;
    /** True when nothing the caller can say to the reader applies (a 500, a dead network). */
    fatal?: boolean;
    /** True on a 401 or 419: the session or its token expired. */
    expired?: boolean;
    /** True on a 429: refused for asking too often. */
    throttled?: boolean;
    /**
     * True on a 403: the per-record authorization check refused (ADR-0068 D3).
     * Distinguished from `fatal` because a refusal is an expected outcome of a
     * working feature and the reader is owed a reason, where a 500 is not.
     */
    forbidden?: boolean;
    /** Retry-After in milliseconds, when the server sent one with a 429. */
    retryAfterMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && ! Array.isArray(value);
}

function bagOf(body: unknown): InlineBag | undefined {
    if (! isRecord(body)) {
        return undefined;
    }

    const bag = body.oriel;

    return isRecord(bag) ? (bag as InlineBag) : undefined;
}

function stateOf(body: unknown): Record<string, unknown> | undefined {
    if (! isRecord(body)) {
        return undefined;
    }

    const state = body.state;

    return isRecord(state) ? state : undefined;
}

/**
 * Laravel's `errors` bag, flattened to one message per key, which is what the
 * form's own error surface holds. The first message wins, as it does everywhere
 * else in this codebase.
 */
function errorsOf(body: unknown): Record<string, string> | undefined {
    if (! isRecord(body) || ! isRecord(body.errors)) {
        return undefined;
    }

    const flattened: Record<string, string> = {};

    for (const [key, value] of Object.entries(body.errors)) {
        if (typeof value === "string") {
            flattened[key] = value;

            continue;
        }

        if (Array.isArray(value) && typeof value[0] === "string") {
            flattened[key] = value[0];
        }
    }

    return Object.keys(flattened).length > 0 ? flattened : undefined;
}

function toMethod(method: string): NonVisitMethod {
    return method === "put" || method === "patch" ? method : "post";
}

/**
 * Sends one non-navigating save. Never navigates, never throws: every outcome
 * comes back as a resolved response, because the caller's job on any failure is
 * the same shape (put the values back, say what happened).
 */
export async function postFormSave(
    url: string,
    method: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
): Promise<OrielFormSaveResponse> {
    const result = await sendJson(toMethod(method), url, body, signal);

    if (result.ok) {
        return {
            ok: true,
            state: stateOf(result.data),
            oriel: bagOf(result.data),
        };
    }

    const { failure } = result;

    if (failure.kind === "offline") {
        return { ok: false, fatal: true };
    }

    return {
        ok: false,
        errors: errorsOf(failure.body),
        oriel: bagOf(failure.body),
        // Everything that is not a validation failure leaves the form's own error
        // surface empty, so the caller speaks through the shared ADR-0035 Part B
        // message instead. `forbidden` is carried separately from `fatal` for
        // exactly that reason: it HAS a message, and fatal is the silent one.
        fatal: failure.kind === "fatal",
        expired: failure.kind === "expired",
        throttled: failure.kind === "throttled",
        forbidden: failure.kind === "forbidden",
        retryAfterMs: failure.retryAfter,
    };
}
