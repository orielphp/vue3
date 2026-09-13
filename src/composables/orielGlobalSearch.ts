import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import { toast } from "vue-sonner";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { getJson } from "@/lib/nonVisit";
import { isDev } from "@/protocol";

// What to wait when a 429 carries no Retry-After, matching orielAsyncOptions.
const DEFAULT_THROTTLE_COOL_OFF_MS = 10_000;

// The client side of global search (ADR-0052 D3). It rides the SAME read-only
// GET transport as the async options contract (ADR-0031 D1/D3) with a grouped
// payload instead of option pairs, so there is one non-visit dialect rather
// than two: `?search=`, debounced, request-id ordered, throttle-aware.
//
// The debounce default is 500ms, which is Filament v5.7.5's own
// (`Panel/Concerns/HasGlobalSearch.php:110`, `?? '500ms'`) and deliberately NOT
// the 1000ms the async select uses: v5 sets these two separately and this one
// is the faster of the pair.
export const GLOBAL_SEARCH_DEBOUNCE_MS = 500;

/**
 * One action beside one result (ADR-0078). The keys are `Action`'s, because the
 * server descriptor deliberately emits `Action`'s vocabulary rather than a
 * second one: `url` XOR `action`, `method` (post when absent), `color`
 * (primary when absent), and the three flags present only when true.
 *
 * `url` and `action` are exclusive on the server, which is what lets the
 * renderer derive the ELEMENT from them: a navigating action is an anchor, a
 * mutating one is a button. Nothing authors that choice twice.
 */
export interface GlobalSearchResultAction {
    label: string;
    /** Navigation. Renders an anchor. */
    url?: string;
    /** Mutation. Renders a button that posts through the non-visit seam. */
    action?: string;
    method?: "post" | "put" | "patch" | "delete";
    icon?: string;
    iconPosition?: "before" | "after";
    /**
     * UNSET RESOLVES TO `sm`, and it is at parity rather than a choice of ours:
     * v5 derives an icon size from the action size for a small button,
     * `$iconSize ??= match ($size) { Size::ExtraSmall, Size::Small =>
     * IconSize::Small, default => null }`
     * (`support/src/View/Concerns/CanGenerateButtonHtml.php:74-77` at v5.8.1,
     * `2a8d99a`). A result action is Small, so v5 lands on `sm` here too.
     */
    iconSize?: string;
    color?: string;
    badge?: string | number;
    badgeColor?: string;
    /**
     * NO RESOLVED DEFAULT, and that is REDUNDANT rather than missing — measured
     * 2026-09-13 by a mutation check that refused to fail.
     *
     * v5 resolves an unset badge size to `Size::ExtraSmall`
     * (`support/src/View/Concerns/CanGenerateButtonHtml.php:68` at v5.8.1), and
     * `lookup()` returns "" for `undefined` (`lib/displayTuners.ts:98-100`), so
     * a `?? "xs"` here looks like the fix. It is not: the vendored badge's own
     * cva base already carries `text-xs` (`ui/badge/index.ts:7`), so an unset
     * badge size ALREADY paints extra-small and the two agree.
     *
     * A `?? "xs"` was written, and the mutation check that removed it again
     * stayed GREEN, which is what exposed the assertion as vacuous rather than
     * the code as correct. It was reverted rather than shipped: a redundant
     * default is a second place for the same fact to drift from. This is the
     * same distinction ADR-0071's amendment drew when it KEPT a redundant
     * `whitespace-nowrap` and DELETED an inert `text-right`.
     */
    badgeSize?: string;
    /**
     * UNSET RESOLVES TO `sm`, CHANGED FROM `xs` on 2026-09-13 (the eleventh
     * election's in-election verdict 1), which REPAINTS every result action in
     * every consumer.
     *
     * v5 forces `->defaultSize(Size::Small)` on every result action at
     * construction (`panels/src/GlobalSearch/GlobalSearchResult.php:27-29`) and
     * `getSize()` falls back to it (`actions/src/Concerns/HasSize.php:33-36`),
     * so the `Size::Medium` branch at `CanGenerateButtonHtml.php:63-64` is
     * UNREACHABLE for this surface — the pool entry cited it as though it were
     * the comparison, making the gap look like two steps when it is one.
     *
     * The change was gated on a stated first move: read ADR-0078 for an
     * explicit defence of `xs` before touching it, because a compact popup
     * might have chosen it deliberately. There is none — searched across
     * ADR-0078 and ADR-0052 for any reasoning about compactness, density or
     * this value, with the only `xs` hit being an incidental note that the size
     * tuner "legitimately emits `text-xs` on every control". So it was a
     * narrowing nobody had defended rather than a divergence anybody had
     * chosen.
     */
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
     * Absent for a resource that declares none, which is the common case and
     * the reason the key is optional rather than an empty array: the popup
     * stays exactly what ADR-0052 shipped when nothing declares actions.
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
    // True once a non-blank term is in flight or answered, which is what
    // switches the panel from "type to search" to results/empty.
    active: ComputedRef<boolean>;
    loading: Ref<boolean>;
    groups: Ref<GlobalSearchGroup[]>;
    // The flat count, which the live region announces and the keyboard model
    // walks. Kept here rather than recomputed per consumer.
    count: ComputedRef<number>;
}

/**
 * Shape-tolerant, entry-wise, exactly as ADR-0031 D6 requires of fetched data:
 * a malformed body dev-warns and renders the valid remainder, never throws.
 */
/**
 * The actions on one result, kept to the same tolerance rule as the results
 * themselves (ADR-0078): an action needs a label AND somewhere to go, and one
 * that has neither is dropped rather than rendered as a control that does
 * nothing when clicked. The server refuses to serialize such an action at all,
 * so reaching this branch means a hand-rolled endpoint, which is exactly the
 * case tolerance exists for.
 *
 * Everything else is passed through as declared. The renderer owns the
 * defaults, so an absent key here means "the renderer decides", which is the
 * same contract canonical minimisation gives every other surface.
 */
function tolerantActions(raw: unknown[]): GlobalSearchResultAction[] {
    const actions: GlobalSearchResultAction[] = [];

    for (const entry of raw) {
        const action = entry as GlobalSearchResultAction | null;

        if (typeof action?.label !== "string") {
            continue;
        }

        if (typeof action.url !== "string" && typeof action.action !== "string") {
            continue;
        }

        actions.push(action);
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

            if (typeof title !== "string" || typeof url !== "string") {
                dropped += 1;

                continue;
            }

            const validActions = Array.isArray(actions) ? tolerantActions(actions) : [];
            dropped += Array.isArray(actions) ? actions.length - validActions.length : 0;

            valid.push({
                title,
                url,
                // Canonical minimisation means the key is ABSENT on a resource
                // that declares no details, so undefined is the ordinary case
                // rather than an error.
                details: typeof details === "object" && details !== null ? (details as Record<string, string>) : undefined,
                // Likewise absent for a resource declaring no actions. Kept
                // undefined rather than [] so the renderer's "no actions"
                // branch is one check rather than two.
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
            // Stale in-flight responses are ignored through the request id, and
            // the groups clear so a reopened palette never flashes an old search.
            requestId += 1;
            groups.value = [];
            loading.value = false;

            return;
        }

        // Loading goes true on the FIRST keystroke rather than when the request
        // leaves, so the panel never shows "no results" for a term it has not
        // asked about yet.
        loading.value = true;
        timer = setTimeout(() => fetchNow(search), deps.debounceMs());
    });

    return { active, loading, groups, count };
}
