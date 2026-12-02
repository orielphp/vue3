import { sendJson } from "@/lib/nonVisit";
import { decodeWrite, toWriteMethod, type WriteResponse } from "@/lib/nonVisitWrite";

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

export interface OrielFormSaveResponse extends WriteResponse {
    /** Values the server wrote back, applied over the named fields only. */
    state?: Record<string, unknown>;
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
    const response = decodeWrite(await sendJson(toWriteMethod(method), url, body, signal));
    const state = response.data?.state;

    return {
        ...response,
        state: typeof state === "object" && state !== null && !Array.isArray(state) ? (state as Record<string, unknown>) : undefined,
    };
}
