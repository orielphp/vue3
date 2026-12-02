import { computed, onScopeDispose, ref, watch, type ComputedRef, type Ref } from "vue";
import { toast } from "vue-sonner";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import type { ComboOption } from "@/composables/orielOptionsCombobox";
import { getJson } from "@/lib/nonVisit";
import { isDev } from "@/protocol";

// The wait when a 429 carries no Retry-After; Laravel's throttle always sends one, so this covers
// a proxy that strips it.
const DEFAULT_THROTTLE_COOL_OFF_MS = 10_000;

// The client side of the async options contract: a read-only GET to the optionsUrl with ?search=,
// debounced (v5's default 1000ms), firing from one typed character (an empty query shows the
// static options and never fetches). The response is the pairs encoding, tolerated entry-wise: a
// malformed body dev-warns and renders the valid remainder, never throws. Mutations stay Inertia
// visits.
export interface AsyncOptionsDeps {
    url: () => string | undefined;
    query: Readonly<Ref<string>>;
    debounceMs: () => number;
    // The wire's `lazyOptions`: no embedded option list, so the endpoint owns the unsearched first
    // page too. Absent means the options rode the node and nothing is fetched until the user
    // types.
    lazy?: () => boolean;
}

export interface AsyncOptions {
    // Whether the endpoint serves the current query, switching the list source and disabling
    // client filtering. Under `lazy` it is true once the first page lands: there are no static
    // options to filter, and an empty query is still a server answer.
    active: ComputedRef<boolean>;
    loading: Ref<boolean>;
    results: Ref<ComboOption[]>;
    // Called when the list opens: fetches the unsearched first page once per field, in the lazy
    // mode only.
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

        if ((typeof value === "string" || typeof value === "number" || typeof value === "bigint") && (typeof label === "string" || typeof label === "number")) {
            pairs.push((entry as { disabled?: unknown }).disabled === true ? { value, label: String(label), disabled: true } : { value, label: String(label) });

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
    // The unsearched first page, held so clearing the search restores it without re-fetching.
    // Undefined until the first open primes it.
    const primed = ref<ComboOption[] | undefined>(undefined);
    const active = computed(() => deps.url() !== undefined && (term.value.length > 0 || (lazy.value && primed.value !== undefined)));

    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestId = 0;

    // Neither the debounced search nor the answer of one in flight outlives the field.
    onScopeDispose(() => {
        clearTimeout(timer);
        requestId += 1;
    });
    // Whether the unsearched page has been asked for, not whether it arrived: a second open during
    // the first request must not fire again, and a failed fetch must not re-fire on every open. A
    // clear does re-fire it while it is unprimed, failed or dropped as stale (see the term watch),
    // and a failure there toasts again.
    let openFetched = false;
    // The throttle cool-off. This endpoint fires per keystroke, so it is the one non-visit call a
    // rate limiter realistically catches, and hammering it would keep the window closed. Nothing
    // auto-retries: fetches are suppressed until Retry-After elapses, and the list falls back to
    // its static options meanwhile.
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

            // The combobox stays open and usable on every failure: an empty remote list is the
            // honest answer, the static options are the fallback, and an expired session or a
            // throttle says so rather than looking like "no matches".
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

        // A search that overtook the first page in flight dropped it as stale, so a clear has no
        // primed page to restore and asks for it again. A first page that failed is asked for
        // again too, on every clear: each try is one request, and the throttle cool-off holds.
        if (search.length === 0 && openFetched && lazy.value && primed.value === undefined) {
            // A table cell serves results under lazy whatever `active` is, so the last search's
            // matches go now rather than when the refetch lands.
            results.value = [];
            fetchNow("");

            return;
        }

        if (deps.url() === undefined || search.length === 0) {
            // Back to the static options: stale in-flight responses are ignored through the
            // request id, and the last results clear so a reopened list never flashes an old
            // search. Under `lazy` there are no static options, so the primed first page is
            // restored from memory.
            requestId += 1;
            results.value = lazy.value && primed.value !== undefined ? primed.value : [];
            loading.value = false;

            return;
        }

        loading.value = true;
        timer = setTimeout(() => fetchNow(search), deps.debounceMs());
    });

    // A url that changes under a typed term (a polymorphic picker switching type) invalidates what
    // was fetched for the old one and owes the term a search against the new: a term typed while
    // there was no url never searched at all.
    watch(
        () => deps.url(),
        (url) => {
            if (timer !== undefined) {
                clearTimeout(timer);
                timer = undefined;
            }

            requestId += 1;
            results.value = [];
            primed.value = undefined;
            openFetched = false;

            if (url === undefined || term.value.length === 0) {
                loading.value = false;

                return;
            }

            loading.value = true;
            timer = setTimeout(() => fetchNow(term.value), deps.debounceMs());
        },
    );

    function open(): void {
        if (!lazy.value || openFetched) {
            return;
        }

        openFetched = true;
        fetchNow("");
    }

    return { active, loading, results, open };
}
