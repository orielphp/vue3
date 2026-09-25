import type { InlineBag } from "@/lib/inlineBag";
import { type NonVisitMethod, sendJson } from "@/lib/nonVisit";

/**
 * The non-navigating form save. It copies the cell edit's shape: the author declares the endpoint
 * with a `*Using(url)` setter, this module owns the transport and response contract, and the
 * composable owns the optimism and rollback.
 *
 * What it sends is what a submit sends: `form.data()` after the same transform, so the selection
 * envelope, the opener's extras and the rendered-field filter all apply, and one FormRequest
 * validates both transports.
 *
 * The endpoint answers 200 with `{ state?, oriel? }`, 403 with `{ message?, oriel? }` when
 * per-record authorization refuses, or 422 with `{ message, errors, oriel? }`, the Laravel
 * validation bag. `state` holds values the server decided (an `updated_at`, a recomputed total)
 * and is a patch of named values, not a re-render, so keystrokes typed while the request was in
 * flight survive.
 *
 * It goes through `sendJson`, so through Inertia's HTTP client, and carries the XSRF-TOKEN cookie
 * as `X-XSRF-TOKEN` as a visit does. Neither Pest layer can prove that, since CSRF is skipped in
 * the testing environment.
 */

export interface OrielFormSaveResponse {
    ok: boolean;
    /** Values the server wrote back, applied over the named fields only. */
    state?: Record<string, unknown>;
    /** The validation bag, when the save was rejected with a 422. */
    errors?: Record<string, string>;
    /** The inline notifications/effects bag. */
    oriel?: InlineBag;
    /** True when nothing the caller can say to the reader applies (a 500, a dead network). */
    fatal?: boolean;
    /** True on a 401 or 419: the session or its token expired. */
    expired?: boolean;
    /** True on a 429: refused for asking too often. */
    throttled?: boolean;
    /**
     * True on a 403: the per-record authorization check refused. Apart from `fatal` because a
     * refusal is an expected outcome and the reader is owed a reason.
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
        // Everything but a validation failure leaves the form's error surface empty, so the caller
        // speaks through the shared failure message. `forbidden` is apart from `fatal` because it
        // has a message; fatal is the silent one.
        fatal: failure.kind === "fatal",
        expired: failure.kind === "expired",
        throttled: failure.kind === "throttled",
        forbidden: failure.kind === "forbidden",
        retryAfterMs: failure.retryAfter,
    };
}
