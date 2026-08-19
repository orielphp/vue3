import { http } from "@inertiajs/vue3";

/**
 * The one failure contract for a non-visit call (ADR-0035 Part B).
 *
 * Oriel has four requests that are not Inertia visits: a modal's prefill fetch
 * (ADR-0018 D3), an async options fetch (ADR-0031 D1), an inline cell edit
 * (ADR-0033 D1), and a file upload (ADR-0042), which is the first to send bytes
 * and still needed no exception. A visit gets all of this for free, because
 * Inertia's router owns the response: a 419 reloads, a 422 routes errors, a 500
 * shows the error modal. A bare fetch owns none of it, and the first two of ours
 * caught everything into a single silent branch, so an expired session looked
 * exactly like an empty result set. The audit called that swallowing; this
 * module is the shared classification that closes it.
 *
 * Deliberately NOT handled here: retrying. A 429 is reported once and, where a
 * caller fires per keystroke, backed off until Retry-After elapses. Nothing
 * auto-retries, because the caller that could not get an answer the first time
 * has no reason to believe a second identical request is more welcome.
 */

export type NonVisitFailureKind =
    /** 422: the server looked at the payload and rejected it. */
    | "validation"
    /**
     * 401 or 419: the session or its token expired, so the request was never
     * seen by the application. Nothing the caller can retry fixes it. 401 is the
     * realistic status for the two GETs, because Inertia's client sends
     * X-Requested-With, so Laravel answers an unauthenticated read with JSON
     * rather than redirecting to a login page; 419 is what a mutating call gets
     * from the CSRF middleware.
     */
    | "expired"
    /** 429: refused for asking too often. Only waiting fixes it. */
    | "throttled"
    /**
     * 403: the application looked at who was asking and refused (ADR-0035 Part B
     * amendment, ADR-0068). Split out of `fatal` when the first surface arrived
     * that produces a 403 ON PURPOSE rather than by accident: a non-navigating
     * save runs its per-record authorization check server side and answers 403
     * when it refuses, so this is an expected outcome of a working feature.
     *
     * `fatal` is deliberately SILENT, because a 500 and a dead network are things
     * the surface's own error state already shows and a toast per dropped request
     * is noise. A refusal is the opposite: nothing else on the page says it, and a
     * reader who flipped a toggle and saw it flip back has been told nothing at
     * all. So it needs its own kind in order to have its own message.
     */
    | "forbidden"
    /** Any other non-2xx: a 500, a 404. */
    | "fatal"
    /** No response at all: the network died, or the request was aborted. */
    | "offline";

export interface NonVisitFailure {
    kind: NonVisitFailureKind;
    /** Absent when the request never got a response. */
    status?: number;
    /** The parsed body, when there was one and it was JSON. */
    body?: unknown;
    /** Retry-After in milliseconds, when the server sent one (429 and 503). */
    retryAfter?: number;
}

export type NonVisitResult = { ok: true; data: unknown } | { ok: false; failure: NonVisitFailure };

/**
 * Inertia's client REJECTS on any status past 400, with an error carrying the
 * response. Duck-typed rather than instanceof-checked against core's
 * HttpResponseError: `@inertiajs/core` is a transitive dependency here, not a
 * declared peer, and the shape is the contract this needs.
 */
function responseOf(error: unknown): { status: number; data: string; headers: Record<string, string> } | undefined {
    const response = (error as { response?: unknown } | null)?.response;

    if (typeof response !== "object" || response === null) {
        return undefined;
    }

    const { status, data, headers } = response as { status?: unknown; data?: unknown; headers?: unknown };

    if (typeof status !== "number") {
        return undefined;
    }

    return {
        status,
        data: typeof data === "string" ? data : "",
        headers: typeof headers === "object" && headers !== null ? (headers as Record<string, string>) : {},
    };
}

export function parseJson(data: string): unknown {
    try {
        return JSON.parse(data);
    } catch {
        return undefined;
    }
}

/**
 * Retry-After is seconds or an HTTP date (RFC 9110). Laravel's throttle
 * middleware sends seconds, verified in ThrottleRequests::getHeaders, but a
 * proxy in front of it may send the date form, so both are read. Anything
 * unreadable is treated as absent rather than guessed at.
 */
export function retryAfterMs(headers: Record<string, string>, now: number): number | undefined {
    const raw = headers["retry-after"] ?? headers["Retry-After"];

    if (raw === undefined || raw === "") {
        return undefined;
    }

    const seconds = Number(raw);

    if (Number.isFinite(seconds)) {
        return Math.max(0, seconds * 1000);
    }

    const at = Date.parse(raw);

    return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

export function classifyStatus(status: number): NonVisitFailureKind {
    if (status === 422) {
        return "validation";
    }

    if (status === 401 || status === 419) {
        return "expired";
    }

    if (status === 429) {
        return "throttled";
    }

    if (status === 403) {
        return "forbidden";
    }

    return "fatal";
}

/** Turns a rejection from Inertia's HTTP client into the shared failure shape. */
export function classifyFailure(error: unknown, now: number = Date.now()): NonVisitFailure {
    const response = responseOf(error);

    if (response === undefined) {
        return { kind: "offline" };
    }

    return {
        kind: classifyStatus(response.status),
        status: response.status,
        body: parseJson(response.data),
        retryAfter: retryAfterMs(response.headers, now),
    };
}

/** The verbs Inertia's client accepts. */
export type NonVisitMethod = "get" | "post" | "put" | "patch" | "delete";

/**
 * THE transport. Every non-visit request in `src/**` goes through this one
 * function, which is why `tests/nonVisitSeam.test.ts` now sanctions a single
 * module instead of two (consolidated 2026-07-26; the guard's own note asked
 * for it).
 *
 * It runs on Inertia's own HTTP client, the one every visit uses, so it carries
 * exactly the credentials and configuration a visit carries (the ADR-0033
 * amendment: not navigating is not the same as not being Inertia). The client
 * stringifies an object body, sets its Content-Type, adds X-Requested-With, and
 * attaches the XSRF header read from the cookie. A host that reconfigures the
 * client reconfigures every non-visit call with it.
 *
 * Never throws: a failure comes back classified, because the shared
 * classification (ADR-0035 Part B) is the whole point of having one seam.
 */
export async function sendJson(
    method: NonVisitMethod,
    url: string,
    data?: unknown,
    signal?: AbortSignal,
): Promise<NonVisitResult> {
    try {
        const response = await http.getClient().request({
            method,
            url,
            // Omitted rather than sent as undefined, so a GET's request shape is
            // byte-identical to what the pre-consolidation getJson produced.
            ...(data === undefined ? {} : { data }),
            headers: { Accept: "application/json" },
            signal,
        });

        return { ok: true, data: parseJson(response.data) };
    } catch (error) {
        return { ok: false, failure: classifyFailure(error) };
    }
}

/**
 * A read-only non-visit GET: the reader half of the seam, used by the modal
 * prefill (ADR-0018 D3) and the async options fetch (ADR-0031 D1).
 */
export function getJson(url: string, signal?: AbortSignal): Promise<NonVisitResult> {
    return sendJson("get", url, undefined, signal);
}

/** Bytes moved so far, as the upload progress affordance reads them. */
export interface UploadProgress {
    /** 0 to 1, or undefined while the total length is unknown. */
    progress?: number;
    /** Undefined for the same reason: an indeterminate upload has no percentage. */
    percentage?: number;
    loaded: number;
    total?: number;
}

/**
 * The fourth caller on this seam, and the first that sends bytes (ADR-0042).
 *
 * It needed NO exception and no allowlist change, which is worth stating because
 * the obvious assumption was the opposite. Inertia's own HTTP client is
 * XMLHttpRequest-based: it passes a FormData body through untouched (so the
 * browser sets the multipart boundary), it exposes `xhr.upload.onprogress` as
 * `onUploadProgress`, and it aborts on a signal. Progress and cancel therefore
 * come from the client every other Oriel request already uses, with the same
 * credentials, the same XSRF header from the cookie, and the same ADR-0035 Part
 * B classification on the way out.
 *
 * The one thing it must NOT do is set Content-Type. A multipart body is only
 * parseable with the boundary the browser generates, and naming the type by hand
 * throws that away.
 */
export async function sendForm(
    url: string,
    body: FormData,
    options: { signal?: AbortSignal; onProgress?: (progress: UploadProgress) => void } = {},
): Promise<NonVisitResult> {
    try {
        const response = await http.getClient().request({
            method: "post",
            url,
            data: body,
            headers: { Accept: "application/json" },
            signal: options.signal,
            onUploadProgress: options.onProgress,
        });

        return { ok: true, data: parseJson(response.data) };
    } catch (error) {
        return { ok: false, failure: classifyFailure(error) };
    }
}
