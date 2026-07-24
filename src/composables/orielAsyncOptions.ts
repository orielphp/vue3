import { useHttp } from "@inertiajs/vue3";
import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import type { ComboOption } from "@/composables/orielOptionsCombobox";
import { isDev } from "@/protocol";

// The client side of the async options contract (ADR-0031 D1/D3): a read-only
// GET to the wire's optionsUrl with ?search=, debounced (v5 default 1000ms),
// firing only from one typed character (min-chars 1: an empty query shows the
// static options instead, and never fetches). The response is the ADR-0006
// pairs encoding, shape-tolerated entry-wise: a malformed body dev-warns and
// renders the valid remainder, never throws. Mutations stay Inertia visits;
// this is the ADR-0018 D3 containment applied to options.
export interface AsyncOptionsDeps {
    url: () => string | undefined;
    query: Ref<string>;
    debounceMs: () => number;
}

export interface AsyncOptions {
    // Whether the current (trimmed, non-empty) query is served by the
    // endpoint, which switches the list source and disables client filtering.
    active: ComputedRef<boolean>;
    loading: Ref<boolean>;
    results: Ref<ComboOption[]>;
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

    const term = computed(() => deps.query.value.trim());
    const active = computed(() => deps.url() !== undefined && term.value.length > 0);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestId = 0;

    function fetchNow(search: string): void {
        const url = deps.url();

        if (url === undefined) {
            return;
        }

        const id = ++requestId;
        loading.value = true;

        const separator = url.includes("?") ? "&" : "?";

        useHttp({})
            .get(`${url}${separator}search=${encodeURIComponent(search)}`)
            .then((data: unknown) => {
                if (id === requestId) {
                    results.value = tolerantPairs(data);
                    loading.value = false;
                }
            })
            .catch(() => {
                if (id === requestId) {
                    results.value = [];
                    loading.value = false;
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
            // reopened list never flashes an old search.
            requestId += 1;
            results.value = [];
            loading.value = false;

            return;
        }

        loading.value = true;
        timer = setTimeout(() => fetchNow(search), deps.debounceMs());
    });

    return { active, loading, results };
}
