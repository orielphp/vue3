import { computed, onScopeDispose, ref, watch, type ComputedRef, type Ref } from "vue";
import { toast } from "vue-sonner";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { navigableUrl } from "@/lib/navigableUrl";
import { getJson } from "@/lib/nonVisit";
import { isDev } from "@/protocol";

// The wait when a 429 carries no Retry-After, as in orielAsyncOptions.
const DEFAULT_THROTTLE_COOL_OFF_MS = 10_000;

// The client side of global search. It rides the async options contract's read-only GET transport
// with a grouped payload instead of option pairs, so there is one non-visit dialect: `?search=`,
// debounced, request-id ordered, throttle-aware. The debounce is 500ms, v5's own for global
// search, where the async select uses 1000ms; v5 sets the two separately.
export const GLOBAL_SEARCH_DEBOUNCE_MS = 500;

/**
 * Whether the search shortcut leaves this keydown alone. It yields only to a field that already used
 * the chord, as the markdown editor's link command does by preventing the default, and opens from
 * any other field (ADR-0154 S1).
 */
export function searchShortcutYields(event: KeyboardEvent): boolean {
    return event.defaultPrevented;
}

/**
 * One action beside one result. The keys are `Action`'s: `url` or `action`, `method` (post when
 * absent), `color` (primary when absent), and three flags present only when true. `url` and
 * `action` are exclusive on the server, so the renderer derives the element: a navigating action
 * is an anchor, a mutating one a button.
 */
export interface GlobalSearchResultAction {
    label: string;
    url?: string;
    /** Mutation; renders a button that posts through the non-visit seam. */
    action?: string;
    method?: "post" | "put" | "patch" | "delete";
    icon?: string;
    iconPosition?: "before" | "after";
    /**
     * Unset resolves to `sm`, as in v5, which derives an icon size of Small from a Small button,
     * and a result action is Small.
     */
    iconSize?: string;
    color?: string;
    badge?: string | number;
    badgeColor?: string;
    /**
     * No resolved default, because it would be redundant: v5 resolves an unset badge size to extra
     * small, and the vendored badge's cva base already carries `text-xs`, so an unset badge
     * already paints extra small.
     */
    badgeSize?: string;
    /** Unset resolves to `sm`, as v5 forces a Small default size on every result action. */
    size?: string;
    weight?: string;
    tooltip?: string;
    disabled?: boolean;
    hiddenLabel?: boolean;
    urlInNewTab?: boolean;
}

export interface GlobalSearchResult {
    title: string;
    url: string;
    details?: Record<string, string>;
    /**
     * Absent for a resource declaring none, the common case, and optional rather than an empty
     * array so the popup is unchanged when nothing declares actions.
     */
    actions?: GlobalSearchResultAction[];
}

export interface GlobalSearchGroup {
    label: string;
    results: GlobalSearchResult[];
}

export interface GlobalSearchDeps {
    url: () => string;
    query: Ref<string>;
    debounceMs: () => number;
}

export interface GlobalSearch {
    // True once a non-blank term is in flight or answered, which switches the panel from "type to
    // search" to results or empty.
    active: ComputedRef<boolean>;
    loading: Ref<boolean>;
    groups: Ref<GlobalSearchGroup[]>;
    // The flat count the live region announces and the keyboard walks, computed once here.
    count: ComputedRef<number>;
}

/**
 * Shape-tolerant, entry-wise, as for any fetched data: a malformed body dev-warns and renders the
 * valid remainder, never throws.
 */
/**
 * The actions on one result, under the same tolerance: an action needs a label and somewhere to
 * go, and one lacking either is dropped rather than rendered as an inert control. The server never
 * serializes such an action, so this branch means a hand-rolled endpoint. Everything else passes
 * through; an absent key means the renderer decides.
 */
function tolerantActions(raw: unknown[]): GlobalSearchResultAction[] {
    const actions: GlobalSearchResultAction[] = [];

    for (const entry of raw) {
        const raw = entry as GlobalSearchResultAction | null;

        if (typeof raw?.label !== "string") {
            continue;
        }

        const { url, ...action } = raw;
        const followed = typeof url === "string" ? navigableUrl(url, `global search action "${raw.label}"`) : undefined;

        if (followed === undefined && typeof action.action !== "string") {
            continue;
        }

        actions.push(followed === undefined ? action : { ...action, url: followed });
    }

    return actions;
}

export function tolerantGroups(data: unknown): GlobalSearchGroup[] {
    const raw: unknown = (data as { groups?: unknown } | null)?.groups;

    if (!Array.isArray(raw)) {
        if (isDev()) {
            console.warn("[oriel] The global search endpoint returned no groups array; expected {groups: [{label, results}]}.");
        }

        return [];
    }

    const groups: GlobalSearchGroup[] = [];
    let dropped = 0;

    for (const entry of raw) {
        const label: unknown = (entry as { label?: unknown } | null)?.label;
        const results: unknown = (entry as { results?: unknown } | null)?.results;

        if (typeof label !== "string" || !Array.isArray(results)) {
            dropped += 1;

            continue;
        }

        const valid: GlobalSearchResult[] = [];

        for (const result of results) {
            const title: unknown = (result as { title?: unknown } | null)?.title;
            const url: unknown = (result as { url?: unknown } | null)?.url;
            const details: unknown = (result as { details?: unknown } | null)?.details;
            const actions: unknown = (result as { actions?: unknown } | null)?.actions;

            if (typeof title !== "string" || typeof url !== "string" || navigableUrl(url, `global search result "${title}"`) === undefined) {
                dropped += 1;

                continue;
            }

            const validActions = Array.isArray(actions) ? tolerantActions(actions) : [];
            dropped += Array.isArray(actions) ? actions.length - validActions.length : 0;

            valid.push({
                title,
                url,
                // The key is absent on a resource declaring no details, so undefined is the
                // ordinary case.
                details: typeof details === "object" && details !== null ? (details as Record<string, string>) : undefined,
                // Likewise absent for a resource declaring no actions, and undefined rather than
                // [] so the renderer's no-actions branch is one check.
                actions: validActions.length > 0 ? validActions : undefined,
            });
        }

        if (valid.length > 0) {
            groups.push({ label, results: valid });
        }
    }

    if (dropped > 0 && isDev()) {
        console.warn(`[oriel] The global search endpoint returned ${dropped} malformed entr${dropped === 1 ? "y" : "ies"}.`);
    }

    return groups;
}

export function useGlobalSearch(deps: GlobalSearchDeps): GlobalSearch {
    const groups = ref<GlobalSearchGroup[]>([]);
    const loading = ref(false);
    const errors = orielErrorMessages();

    const term = computed(() => deps.query.value.trim());
    const active = computed(() => term.value.length > 0);
    const count = computed(() => groups.value.reduce((total, group) => total + group.results.length, 0));

    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestId = 0;

    // Neither the debounced search nor the answer of one in flight outlives the field.
    onScopeDispose(() => {
        clearTimeout(timer);
        requestId += 1;
    });
    let throttledUntil = 0;

    function fetchNow(search: string): void {
        if (Date.now() < throttledUntil) {
            loading.value = false;

            return;
        }

        const id = ++requestId;
        loading.value = true;

        const url = deps.url();
        const separator = url.includes("?") ? "&" : "?";

        void getJson(`${url}${separator}search=${encodeURIComponent(search)}`).then((result) => {
            if (id !== requestId) {
                return;
            }

            loading.value = false;

            if (result.ok) {
                groups.value = tolerantGroups(result.data);

                return;
            }

            groups.value = [];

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

        if (search.length === 0) {
            // Stale responses are ignored through the request id, and the groups clear so a
            // reopened palette never flashes an old search.
            requestId += 1;
            groups.value = [];
            loading.value = false;

            return;
        }

        // Loading turns true on the first keystroke rather than when the request leaves, so the
        // panel never shows "no results" for a term not yet asked about.
        loading.value = true;
        timer = setTimeout(() => fetchNow(search), deps.debounceMs());
    });

    return { active, loading, groups, count };
}
