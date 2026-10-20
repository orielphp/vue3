import { http } from "@inertiajs/vue3";
import { parseJson as parseLossless, stringifyJson } from "@/lib/json";

/**
 * The one failure contract for a non-visit call: the modal prefill fetch, the async options fetch,
 * the inline cell edit, the file upload and the other non-navigating writes. A visit gets this
 * from Inertia's router (a 419 reloads, a 422 routes errors, a 500 shows the error modal); a bare
 * request owns none of it, and without a shared classification an expired session reads like an
 * empty result.
 *
 * Nothing auto-retries. A 429 is reported once and, where a caller fires per keystroke, backed off
 * until Retry-After elapses.
 */

export type NonVisitFailureKind =
    /** 422: the server looked at the payload and rejected it. */
    | "validation"
    /**
     * 401 or 419: the session or its token expired, so the application never saw the request, and
     * retrying cannot fix it. 401 is what the GETs get, because Inertia's client sends
     * X-Requested-With and Laravel answers an unauthenticated read with JSON; 419 is what the CSRF
     * middleware gives a mutating call.
     */
    | "expired"
    /** 429: refused for asking too often. Only waiting fixes it. */
    | "throttled"
    /**
     * 403: the application refused who was asking. Apart from `fatal` because a non-navigating
     * save answers 403 on purpose when its per-record check refuses. `fatal` is silent, since the
     * surface's own error state already shows a 500 or a dead network; a refusal shows nowhere
     * else, so it needs its own kind to carry its own message.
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
 * Inertia's client rejects on any status past 400 with an error carrying the response. Duck-typed
 * rather than checked against core's HttpResponseError, because `@inertiajs/core` is transitive
 * here, not a declared peer.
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

function parseJson(data: string): unknown {
    try {
        return parseLossless(data);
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

type TransportConfig = Parameters<ReturnType<typeof http.getClient>["request"]>[0];

/** An unparseable url keeps the default route, so only a url that plainly leaves the page origin is rerouted. */
function isCrossOrigin(url: string): boolean {
    try {
        return new URL(url, window.location.href).origin !== window.location.origin;
    } catch {
        return false;
    }
}

/**
 * Inertia's client attaches the XSRF-TOKEN cookie as X-XSRF-TOKEN to every url it is given, so a
 * url off the page origin must not run on it. This is the same call without credentials: no
 * cookie, no token, no upload progress (fetch exposes none).
 */
async function requestWithoutCredentials(config: TransportConfig): Promise<{ data: string }> {
    const response = await fetch(config.url, {
        method: config.method.toUpperCase(),
        headers: config.headers as Record<string, string>,
        credentials: "omit",
        signal: config.signal,
        body: config.data as FormData | string | undefined,
    });
    const result = {
        status: response.status,
        data: await response.text(),
        headers: Object.fromEntries(response.headers.entries()),
    };

    if (response.status >= 400) {
        throw Object.assign(new Error(`Request failed with status ${response.status}`), { response: result });
    }

    return result;
}

function dispatch(config: TransportConfig): Promise<{ data: string }> {
    return isCrossOrigin(config.url) ? requestWithoutCredentials(config) : http.getClient().request(config);
}

/** The verbs Inertia's client accepts. */
export type NonVisitMethod = "get" | "post" | "put" | "patch" | "delete";

/**
 * The transport. Every non-visit request in `src/**` goes through this one function, which
 * `tests/nonVisitSeam.test.ts` enforces. It runs on Inertia's own HTTP client, so it carries the
 * credentials and configuration a visit carries: the client adds X-Requested-With and attaches the
 * XSRF header from the cookie, and a host that reconfigures the client reconfigures every same-origin
 * call. A url off the page origin skips the client and its handlers entirely, so a host token added
 * there never reaches another origin.
 *
 * Never throws: a failure comes back classified.
 */
export async function sendJson(
    method: NonVisitMethod,
    url: string,
    data?: unknown,
    signal?: AbortSignal,
): Promise<NonVisitResult> {
    try {
        const response = await dispatch({
            method,
            url,
            // Omitted rather than sent as undefined, so a GET carries no data key. Serialized here
            // rather than by the client, whose JSON.stringify throws on a BigInt.
            ...(data === undefined
                ? { headers: { Accept: "application/json" } }
                : { data: stringifyJson(data), headers: { Accept: "application/json", "Content-Type": "application/json" } }),
            signal,
        });

        return { ok: true, data: parseJson(response.data) };
    } catch (error) {
        return { ok: false, failure: classifyFailure(error) };
    }
}

/** A read-only non-visit GET, used by the modal prefill and the async options fetch. */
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
 * The multipart variant, for file uploads. Inertia's client is XMLHttpRequest-based: it passes a
 * FormData body through untouched, exposes `xhr.upload.onprogress` as `onUploadProgress` and
 * aborts on a signal, so progress and cancel come with the same credentials and classification as
 * every other call.
 *
 * It must not set Content-Type: a multipart body parses only with the boundary the browser
 * generates.
 *
 * Any other method is sent as POST carrying Laravel's `_method` spoof, because PHP parses no
 * multipart body on a real PUT, PATCH or DELETE.
 */
export async function sendForm(
    url: string,
    body: FormData,
    options: { signal?: AbortSignal; onProgress?: (progress: UploadProgress) => void; method?: string } = {},
): Promise<NonVisitResult> {
    const method = options.method?.toLowerCase() ?? "post";

    if (method !== "post") {
        body.append("_method", method.toUpperCase());
    }

    try {
        const response = await dispatch({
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
