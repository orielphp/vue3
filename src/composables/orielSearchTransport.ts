import { onScopeDispose, ref, type Ref } from "vue";
import { toast } from "vue-sonner";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { getJson, sendJson } from "@/lib/nonVisit";

// The wait when a 429 carries no Retry-After; Laravel's throttle always sends one, so this covers
// a proxy that strips it.
const DEFAULT_THROTTLE_COOL_OFF_MS = 10_000;

/**
 * The read-only `?search=` GET (or, for an item's select, POST) that async options and global search share: a debounce timer,
 * answers ordered by a request id so a stale one is ignored, and the failure handling. The caller
 * owns what an answer means (`onAnswer`, `onFailed`) and the state it writes.
 *
 * A 429 starts a cool-off. This endpoint fires per keystroke, so it is the one non-visit call a
 * rate limiter realistically catches, and hammering it would keep the window closed. Nothing
 * auto-retries: a fetch inside the window is suppressed, not queued, so the list holds what the
 * failure left (nothing) until the reader's next keystroke past Retry-After. The toast named the
 * wait when the 429 arrived, and `throttled` lets the list say it too, since an empty list would
 * otherwise read as "no results" for a term that was never asked.
 */
export function useSearchTransport<T>(deps: {
    url: () => string | undefined;
    loading: Ref<boolean>;
    parse: (data: unknown) => T;
    onAnswer: (value: T, search: string) => void;
    onFailed: () => void;
    /** A search that posts, naming what it asks about; absent for the plain GET. */
    body?: () => Record<string, unknown> | undefined;
}) {
    const errors = orielErrorMessages();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestId = 0;
    let throttledUntil = 0;
    // True from a 429, and while a search is kept inside its window, until a request really goes out.
    const throttled = ref(false);

    // Neither the debounced search nor the answer of one in flight outlives the field.
    onScopeDispose(() => {
        clearTimeout(timer);
        requestId += 1;
    });

    function clearTimer(): void {
        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }
    }

    /** Ignores the answer of any request in flight. */
    function invalidate(): void {
        requestId += 1;
    }

    function fetchNow(search: string): void {
        const url = deps.url();

        if (url === undefined) {
            return;
        }

        if (Date.now() < throttledUntil) {
            deps.loading.value = false;
            throttled.value = true;

            return;
        }

        throttled.value = false;

        const id = ++requestId;
        deps.loading.value = true;

        const separator = url.includes("?") ? "&" : "?";

        const body = deps.body?.();
        const request = body === undefined
            ? getJson(`${url}${separator}search=${encodeURIComponent(search)}`)
            : sendJson("post", url, { ...body, search });

        void request.then((result) => {
            if (id !== requestId) {
                return;
            }

            deps.loading.value = false;

            if (result.ok) {
                deps.onAnswer(deps.parse(result.data), search);

                return;
            }

            deps.onFailed();

            if (result.failure.kind === "throttled") {
                throttledUntil = Date.now() + (result.failure.retryAfter ?? DEFAULT_THROTTLE_COOL_OFF_MS);
                throttled.value = true;
            }

            const message = messageFor(result.failure, errors);

            if (message !== undefined) {
                toast.error(message);
            }
        });
    }

    /** Loading turns true now, so the panel never says "no results" for a term not yet asked about. */
    function schedule(search: string, debounceMs: number): void {
        deps.loading.value = true;
        timer = setTimeout(() => fetchNow(search), debounceMs);
    }

    return { fetchNow, schedule, clearTimer, invalidate, throttled };
}
