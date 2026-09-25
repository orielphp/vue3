import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import { toast } from "vue-sonner";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import type { ComboOption } from "@/composables/orielOptionsCombobox";
import { getJson } from "@/lib/nonVisit";
import { isDev } from "@/protocol";

// What to wait when a 429 carries no Retry-After. Laravel's throttle middleware
// always sends one, so this only covers a proxy that strips it.
const DEFAULT_THROTTLE_COOL_OFF_MS = 10_000;

// The client side of the async options contract (ADR-0031 D1/D3): a read-only
// GET to the wire's optionsUrl with ?search=, debounced (v5 default 1000ms),
// firing only from one typed character (min-chars 1: an empty query shows the
// static options instead, and never fetches). The response is the ADR-0006
// pairs encoding, shape-tolerated entry-wise: a malformed body dev-warns and
// renders the valid remainder, never throws. Mutations stay Inertia visits;
// this is the ADR-0018 D3 containment applied to options.
export interface AsyncOptionsDeps {
    url: () => string | undefined;
    query: Readonly<Ref<string>>;
    debounceMs: () => number;
    // The wire's `lazyOptions` (ADR-0061 D1): this field has no embedded option
    // list, so the endpoint owns the unsearched first page too, not only the
    // search. Absent means the options rode the node and nothing is fetched
    // until the user types, which is the shipped behaviour unchanged.
    lazy?: () => boolean;
}

export interface AsyncOptions {
    // Whether the current query is served by the endpoint, which switches the
    // list source and disables client filtering. Under `lazy` that is true from
    // the moment the first page lands, since there are no static options to
    // filter and an empty query is still a server answer.
    active: ComputedRef<boolean>;
    loading: Ref<boolean>;
    results: Ref<ComboOption[]>;
    // Called when the list opens. Fetches the unsearched first page exactly
    // once per field, and only in the lazy mode.
    open: () => void;
}

export function tolerantPairs(data: unknown): ComboOption[] {
    if (!Array.isArray(data)) {
        if (isDev()) {
            console.warn("[oriel] An options endpoint returned a non-array body; expected the [{value, label}] pairs encoding.");
        }

        return [];
    }

    const pairs: ComboOption[] = [];
    let dropped = 0;

    for (const entry of data) {
        const value: unknown = (entry as { value?: unknown } | null)?.value;
        const label: unknown = (entry as { label?: unknown } | null)?.label;

        if ((typeof value === "string" || typeof value === "number") && (typeof label === "string" || typeof label === "number")) {
            pairs.push({ value, label: String(label) });

            continue;
        }

        dropped += 1;
    }

    if (dropped > 0 && isDev()) {
        console.warn(`[oriel] An options endpoint returned ${dropped} malformed entr${dropped === 1 ? "y" : "ies"}; expected {value, label} pairs.`);
    }

    return pairs;
}

export function useAsyncOptions(deps: AsyncOptionsDeps): AsyncOptions {
    const results = ref<ComboOption[]>([]);
    const loading = ref(false);
    const errors = orielErrorMessages();

    const term = computed(() => deps.query.value.trim());
    const lazy = computed(() => deps.lazy?.() === true && deps.url() !== undefined);
    // The unsearched first page, held so clearing the search box restores it
    // instead of re-fetching it. Undefined until the first open primes it.
    const primed = ref<ComboOption[] | undefined>(undefined);
    const active = computed(() => deps.url() !== undefined && (term.value.length > 0 || (lazy.value && primed.value !== undefined)));

    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestId = 0;
    // Whether the unsearched page has been ASKED for, which is not the same as
    // having arrived: a second open while the first request is still in flight
    // must not fire a second one, and a failed fetch must not re-fire on every
    // subsequent open either.
    let openFetched = false;
    // The throttle cool-off (ADR-0035 Part B). This endpoint fires per keystroke,
    // so it is the one non-visit call a rate limiter realistically catches, and
    // hammering it through the limiter's window would keep it closed. Nothing
    // auto-retries: further fetches are simply suppressed until Retry-After
    // elapses, and the list falls back to its static options meanwhile.
    let throttledUntil = 0;

    function fetchNow(search: string): void {
        const url = deps.url();

        if (url === undefined) {
            return;
        }

        if (Date.now() < throttledUntil) {
            loading.value = false;

            return;
        }

        const id = ++requestId;
        loading.value = true;

        const separator = url.includes("?") ? "&" : "?";

        void getJson(`${url}${separator}search=${encodeURIComponent(search)}`).then((result) => {
            if (id !== requestId) {
                return;
            }

            loading.value = false;

            if (result.ok) {
                results.value = tolerantPairs(result.data);

                if (search === "") {
                    primed.value = results.value;
                }

                return;
            }

            // The combobox stays open and usable on every failure: an empty
            // remote list is the honest answer, and the static options are what
            // it falls back to. What changed is that an expired session or a
            // throttle now says so instead of looking like "no matches".
            results.value = [];

            if (result.failure.kind === "throttled") {
                throttledUntil = Date.now() + (result.failure.retryAfter ?? DEFAULT_THROTTLE_COOL_OFF_MS);
            }

            const message = messageFor(result.failure, errors);

            if (message !== undefined) {
                toast.error(message);
            }
        });
    }

    watch(term, (search) => {
        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }

        if (deps.url() === undefined || search.length === 0) {
            // Back to the static options: stale in-flight responses are
            // ignored through the request id, and the last results clear so a
            // reopened list never flashes an old search. Under `lazy` there are
            // no static options to fall back to, so the primed first page is
            // restored from memory rather than re-requested.
            requestId += 1;
            results.value = lazy.value && primed.value !== undefined ? primed.value : [];
            loading.value = false;

            return;
        }

        loading.value = true;
        timer = setTimeout(() => fetchNow(search), deps.debounceMs());
    });

    function open(): void {
        if (!lazy.value || openFetched) {
            return;
        }

        openFetched = true;
        fetchNow("");
    }

    return { active, loading, results, open };
}
