import { router } from "@inertiajs/vue3";
import { getCurrentInstance, inject, ref, type InjectionKey, type Ref } from "vue";
import { orielEnvelopePropKey, orielRegionNameKey, orielRegionPropPath } from "@/composables/orielPage";
import { isDev } from "@/protocol";

/**
 * The header the page reads its loaded set from (ADR-0099 D6), matching
 * `Page::LOADED_HEADER` in the core.
 */
export const ORIEL_LOADED_HEADER = "X-Oriel-Loaded";

/**
 * How many follow-ups naming one node may LAND without it arriving before the
 * registry stops asking. Reaching it means the server withholds a key the
 * renderer names, which is a bug, and without a ceiling it would be a request
 * loop against the server. A follow-up that fails is not counted, so a
 * container still retries on every re-entry, as v5's does.
 */
const MAX_ATTEMPTS = 3;

/**
 * The page-level memory of which deferred nodes the renderer has loaded or is
 * asking for (ADR-0099 member 13). v5 keeps the same memory on its Livewire
 * component (`loadedDeferredSchemas`); a stateless Inertia server cannot, so
 * the renderer keeps it and sends it.
 */
export interface OrielDeferredRegistry {
    /**
     * Ask for a withheld node: its key joins the loaded set and one follow-up is
     * queued for its scope. Every node asking in the same tick shares that one
     * follow-up per scope (member 12). `renew` is for a node that sees a fresh
     * withheld response while its follow-up is in flight: that follow-up was
     * sent from an older page state, so it is cancelled and sent again.
     */
    request(key: string, only: string[], renew?: boolean): void;
    /** A node has arrived, which clears its attempt count. */
    arrived(key: string): void;
    /**
     * The headers every partial of this page sends so nothing already loaded is
     * withheld again, or nothing while no deferred node exists.
     */
    headers(): Record<string, string>;
    /**
     * A same-scope visit carrying the loaded set is starting, and its response
     * will fill every key the follow-up in flight would have: cancel that
     * follow-up, whose older response would otherwise land after it and put the
     * old state back (Inertia applies an async response on any same-path page).
     */
    supersede(only: string[] | undefined): void;
    /**
     * Whether a follow-up naming this key was CANCELLED before it landed, by
     * Inertia (a visit leaving the path cancels every async request) or by a
     * supersede whose visit then never answered. A node that is still withheld
     * asks again at the next response while its key is owed. A follow-up that
     * FAILED leaves nothing owed: that node waits for the next visit (D4).
     */
    isOwed(key: string): boolean;
    /**
     * Bumped on every page response, by `OrielPage`. Inertia keeps a prop's old
     * object when the new one is deep-equal (`preserveEqualProps`), so a node's
     * own props cannot tell it that a response arrived; this can.
     */
    readonly responses: Ref<number>;
    responded(): void;
}

export const orielDeferredKey: InjectionKey<OrielDeferredRegistry> = Symbol("orielDeferredKey");

export function createOrielDeferredRegistry(): OrielDeferredRegistry {
    const loaded = new Set<string>();
    const attempts = new Map<string, number>();
    const owed = new Set<string>();
    const responses = ref(0);
    const queued = new Map<string, { only: string[]; keys: Set<string> }>();
    const inFlight = new Map<string, { keys: Set<string>; cancel?: () => void; renewed?: boolean }>();
    let scheduled = false;

    const scopeId = (only: string[]): string => only.join(",");

    function headers(): Record<string, string> {
        return loaded.size === 0
            ? {}
            : { [ORIEL_LOADED_HEADER]: [...loaded].map(encodeURIComponent).join(",") };
    }

    // Per scope: one key may be deferred in the envelope and in a region at once,
    // and each scope's node has to be asked for on its own reload.
    function isWaiting(key: string, id: string): boolean {
        return queued.get(id)?.keys.has(key) === true || inFlight.get(id)?.keys.has(key) === true;
    }

    function cancel(id: string): Set<string> {
        const entry = inFlight.get(id);

        inFlight.delete(id);
        entry?.cancel?.();

        return entry?.keys ?? new Set();
    }

    function flush(): void {
        scheduled = false;

        for (const [id, { only, keys }] of queued) {
            const entry: { keys: Set<string>; cancel?: () => void; renewed?: boolean } = { keys };

            inFlight.set(id, entry);

            // Async, so it never interrupts a visit the reader started, and it
            // inherits the table visit's failure posture (D4): Inertia's own
            // error handling, with the node left on its loader.
            router.reload({
                only,
                headers: headers(),
                // The errors bag rides every partial; see orielTableState.
                preserveErrors: true,
                // A follow-up reloads the URL it was sent from, and Inertia
                // writes a response's URL on arrival. One landing after a newer
                // visit (another scope's sort) would take that visit's query
                // off the address bar, so a follow-up never moves the URL.
                preserveUrl: true,
                onCancelToken: (token) => {
                    entry.cancel = token.cancel;
                },
                // A renew re-sends its keys at once; any other cancel leaves them
                // owed, so the next response asks again.
                onCancel: () => {
                    if (inFlight.get(id) === entry) {
                        inFlight.delete(id);
                    }

                    if (entry.renewed !== true) {
                        for (const key of keys) {
                            owed.add(key);
                        }
                    }
                },
                // Before the page updates, so a node reading its own arrival
                // never mistakes this response for a newer visit's and renews.
                onBeforeUpdate: () => {
                    if (inFlight.get(id) === entry) {
                        inFlight.delete(id);
                    }

                    for (const key of keys) {
                        attempts.set(key, (attempts.get(key) ?? 0) + 1);
                    }
                },
                onFinish: () => {
                    if (inFlight.get(id) === entry) {
                        inFlight.delete(id);
                    }
                },
            });
        }

        queued.clear();
    }

    function schedule(only: string[], key: string): void {
        const id = scopeId(only);
        const entry = queued.get(id) ?? { only, keys: new Set<string>() };

        entry.keys.add(key);
        queued.set(id, entry);
        owed.delete(key);

        if (!scheduled) {
            scheduled = true;
            queueMicrotask(flush);
        }
    }

    return {
        request(key, only, renew = false) {
            const id = scopeId(only);

            if (isWaiting(key, id)) {
                if (!renew) {
                    return;
                }

                const stale = inFlight.get(id);

                if (stale !== undefined) {
                    stale.renewed = true;
                }

                for (const key of cancel(id)) {
                    schedule(only, key);
                }

                return;
            }

            if ((attempts.get(key) ?? 0) >= MAX_ATTEMPTS) {
                if (isDev()) {
                    console.warn(`[oriel] The server kept withholding the deferred node "${key}" after ${MAX_ATTEMPTS} follow-ups naming it; not asking again.`);
                }

                return;
            }

            loaded.add(key);
            schedule(only, key);
        },
        arrived(key) {
            attempts.delete(key);
            owed.delete(key);
        },
        isOwed: (key) => owed.has(key),
        responses,
        responded() {
            responses.value += 1;
        },
        headers,
        supersede(only) {
            if (only === undefined) {
                return;
            }

            const id = scopeId(only);

            cancel(id);
            queued.delete(id);
        },
    };
}

let active: OrielDeferredRegistry | undefined;

/**
 * Makes a page's registry reachable from a host-mounted component outside the
 * page tree, which is where `OrielModalHost` lives and whose region refresh
 * must carry the loaded set too. Returns the undo for the page's unmount.
 */
export function activateOrielDeferredRegistry(registry: OrielDeferredRegistry): () => void {
    active = registry;

    return () => {
        if (active === registry) {
            active = undefined;
        }
    };
}

/** The page registry a host-mounted component reaches, if a page is mounted. */
export function activeOrielDeferredRegistry(): OrielDeferredRegistry | undefined {
    return active;
}

/**
 * The page's registry, or undefined for a node mounted outside any
 * `OrielPage`, which has no scope to reload and so cannot defer.
 */
export function useOrielDeferredRegistry(): OrielDeferredRegistry | undefined {
    return getCurrentInstance() ? inject(orielDeferredKey, undefined) : undefined;
}

/**
 * The visit option carrying the loaded set, spread into a partial's options.
 * Empty while nothing is deferred, so every partial on a page without a
 * deferred node is sent exactly as before this record.
 */
export function orielLoadedHeaders(registry: OrielDeferredRegistry | undefined): { headers?: Record<string, string> } {
    const headers = registry?.headers() ?? {};

    return Object.keys(headers).length === 0 ? {} : { headers };
}

/**
 * What a follow-up from this position reloads: the enclosing region's prop, or
 * the envelope, the same answer a table's state visit gives (ADR-0039 R2).
 */
export function useOrielReloadScope(): string[] | undefined {
    if (!getCurrentInstance()) {
        return undefined;
    }

    const region = inject(orielRegionNameKey, undefined);

    if (region !== undefined) {
        return [orielRegionPropPath(region)];
    }

    const prop = inject(orielEnvelopePropKey, undefined);

    return prop === undefined ? undefined : [prop];
}
