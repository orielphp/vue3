import { vi } from "vitest";
import { nextTick } from "vue";

/**
 * A fake XMLHttpRequest, so a test drives Inertia's REAL HTTP client.
 *
 * The cell edit posts through `http.getClient()` (the ADR-0033 amendment), and
 * what makes that correct is what the client adds on the way out: the
 * XSRF-TOKEN cookie, URL-decoded, as X-XSRF-TOKEN. Stubbing the client itself
 * would assert nothing about that, so the stub goes one layer lower and the
 * assertions read the headers Inertia actually set.
 */
export interface CapturedRequest {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: unknown;
    /**
     * Answers this request with a JSON body, as the server would, plus optional
     * response headers (Retry-After on a 429, ADR-0035 Part B).
     */
    respond: (status: number, body?: unknown, headers?: Record<string, string>) => void;
    /** Kills the connection, as a dead network would. */
    fail: () => void;
    /** Fires an upload progress event, as the browser does while bytes move. */
    progress: (loaded: number, total: number) => void;
    /** Whether the caller passed an abort signal that has since fired. */
    aborted: () => boolean;
}

/** Installs the fake transport and returns the requests it captures. */
export function stubXhr(): CapturedRequest[] {
    const captured: CapturedRequest[] = [];

    class FakeXhr {
        public status = 0;
        public responseText = "";
        public upload: Record<string, unknown> = {};
        public onload?: () => void;
        public onerror?: () => void;
        public onabort?: () => void;

        private method = "";
        private url = "";
        private readonly headers: Record<string, string> = {};

        public open(method: string, url: string): void {
            this.method = method;
            this.url = url;
        }

        public setRequestHeader(key: string, value: string): void {
            this.headers[key] = value;
        }

        private responseHeaders: Record<string, string> = {};

        public getAllResponseHeaders(): string {
            return Object.entries(this.responseHeaders)
                .map(([key, value]) => `${key}: ${value}`)
                .join("\r\n");
        }

        public aborted = false;

        public abort(): void {
            this.aborted = true;
            this.onabort?.();
        }

        public send(body: unknown): void {
            captured.push({
                method: this.method,
                url: this.url,
                headers: this.headers,
                body,
                respond: (status, payload, headers) => {
                    this.status = status;
                    this.responseText = payload === undefined ? "" : JSON.stringify(payload);
                    this.responseHeaders = headers ?? {};
                    this.onload?.();
                },
                fail: () => this.onerror?.(),
                progress: (loaded: number, total: number) => {
                    const handler = this.upload.onprogress as
                        | ((event: { lengthComputable: boolean; loaded: number; total: number }) => void)
                        | undefined;

                    handler?.({ lengthComputable: true, loaded, total });
                },
                aborted: () => this.aborted,
            });
        }
    }

    vi.stubGlobal("XMLHttpRequest", FakeXhr);

    return captured;
}

/** Seeds the cookie Laravel writes: its value is URL-encoded on the way in. */
export function seedXsrfCookie(token: string): void {
    document.cookie = `XSRF-TOKEN=${encodeURIComponent(token)}`;
}

export function clearXsrfCookie(): void {
    document.cookie = "XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
}

/** Lets the client's own promise chain reach the send. */
export async function settle(): Promise<void> {
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();
}

/** The JSON body of the most recent request. */
export function lastBody(captured: CapturedRequest[]): Record<string, unknown> {
    return JSON.parse(String(captured.at(-1)!.body)) as Record<string, unknown>;
}
