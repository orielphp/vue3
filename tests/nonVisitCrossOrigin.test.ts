import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const inertiaRequest = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    http: { getClient: () => ({ request: inertiaRequest }) },
}));

import { getJson, sendForm, sendJson } from "@/lib/nonVisit";

/**
 * Inertia's HTTP client reads the XSRF-TOKEN cookie and sends it as X-XSRF-TOKEN on every request,
 * whatever the url. A non-visit url off the page origin (an options url, an upload url, a state
 * update url) must never carry that token, so it must not run on that client. These pin the
 * routing and the shape of the cross-origin request; the real request is captured at the browser
 * layer, since a unit test cannot see the header Inertia adds inside its XHR.
 */
const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), { status, headers });
}

function headerNames(init: RequestInit | undefined): string[] {
    return Object.keys((init?.headers ?? {}) as Record<string, string>).map((name) => name.toLowerCase());
}

beforeEach(() => {
    inertiaRequest.mockReset().mockResolvedValue({ status: 200, data: "{}", headers: {} });
    fetchMock.mockReset().mockResolvedValue(jsonResponse(200, { ok: true }));
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("a same-origin non-visit call (the positive control)", () => {
    it.each(["/api/options", "http://localhost:3000/api/options", "api/options", "//localhost:3000/api"])(
        "runs on Inertia's client, which carries the XSRF header: %s",
        async (url) => {
            const result = await sendJson("post", url, { a: 1 });

            expect(result.ok).toBe(true);
            expect(inertiaRequest).toHaveBeenCalledOnce();
            expect(fetchMock).not.toHaveBeenCalled();
        },
    );
});

describe("a cross-origin non-visit call", () => {
    it.each(["https://other.example/options", "http://localhost:3001/options", "//other.example/options"])(
        "never runs on Inertia's client and carries no credentials: %s",
        async (url) => {
            const result = await sendJson("post", url, { a: 1 });

            expect(result).toEqual({ ok: true, data: { ok: true } });
            expect(inertiaRequest).not.toHaveBeenCalled();
            expect(fetchMock).toHaveBeenCalledOnce();

            const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];

            expect(init.credentials).toBe("omit");
            expect(headerNames(init)).not.toContain("x-xsrf-token");
            expect(headerNames(init)).not.toContain("x-csrf-token");
            expect(headerNames(init)).not.toContain("x-requested-with");
            expect(init.body).toBe(JSON.stringify({ a: 1 }));
        },
    );

    it("sends a GET with no body and the JSON accept header", async () => {
        await getJson("https://other.example/options?q=a");

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

        expect(url).toBe("https://other.example/options?q=a");
        expect(init.method).toBe("GET");
        expect(init.body).toBeUndefined();
        expect(headerNames(init)).toContain("accept");
    });

    it("sends an upload as multipart with no Content-Type of ours", async () => {
        const body = new FormData();
        body.append("file", new Blob(["x"]), "x.txt");

        const result = await sendForm("https://other.example/upload", body);

        expect(result.ok).toBe(true);
        expect(inertiaRequest).not.toHaveBeenCalled();

        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];

        expect(init.body).toBe(body);
        expect(init.credentials).toBe("omit");
        expect(headerNames(init)).not.toContain("content-type");
        expect(headerNames(init)).not.toContain("x-xsrf-token");
        expect(headerNames(init)).not.toContain("x-requested-with");
    });

    it("classifies a failure exactly as the shared contract does", async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse(422, { errors: { a: ["bad"] } }));
        expect(await sendJson("post", "https://other.example/x", {})).toMatchObject({
            ok: false,
            failure: { kind: "validation", status: 422, body: { errors: { a: ["bad"] } } },
        });

        fetchMock.mockResolvedValueOnce(jsonResponse(429, {}, { "Retry-After": "7" }));
        expect(await sendJson("post", "https://other.example/x", {})).toMatchObject({
            ok: false,
            failure: { kind: "throttled", status: 429, retryAfter: 7000 },
        });

        fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        expect(await sendJson("post", "https://other.example/x", {})).toEqual({
            ok: false,
            failure: { kind: "offline" },
        });
    });

    it("passes the abort signal through, and an abort reads as offline like Inertia's", async () => {
        const controller = new AbortController();
        fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
            expect(init.signal).toBe(controller.signal);

            return Promise.reject(new DOMException("aborted", "AbortError"));
        });

        const result = await sendJson("get", "https://other.example/x", undefined, controller.signal);

        expect(result).toEqual({ ok: false, failure: { kind: "offline" } });
    });

    it("treats an unparseable url as same-origin, so the existing behaviour is the default", async () => {
        await sendJson("get", "http://[bad");

        expect(inertiaRequest).toHaveBeenCalledOnce();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
