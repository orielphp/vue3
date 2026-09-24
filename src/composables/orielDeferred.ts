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
 * How a follow-up reaches the server. The default reloads the scope; a form
 * whose own state decides what its withheld content holds sends its reactive
 * re-evaluation instead, so that content is built against what the reader has
 * entered rather than the form's defaults (ADR-0103). The registry hands over
 * the scope, the loaded set and its own bookkeeping callbacks, and the visit
 * must pass every one of them through.
 */
export type OrielFollowUpVisit = (options: {
    only: string[];
    headers: Record<string, string>;
    onCancelToken: (token: { cancel: () => void }) => void;
    onCancel: () => void;
    onBeforeUpdate: () => void;
    onFinish: () => void;
}) => void;

const reload: OrielFollowUpVisit = (options) => {
    // Async, so it never interrupts a visit the reader started, and it
    // inherits the table visit's failure posture (D4): Inertia's own error
    // handling, with the node left on its loader.
    router.reload({
        ...options,
        // The errors bag rides every partial; see orielTableState.
        preserveErrors: true,
        // A follow-up reloads the URL it was sent from, and Inertia writes a
        // response's URL on arrival. One landing after a newer visit (another
        // scope's sort) would take that visit's query off the address bar, so
        // a follow-up never moves the URL.
        preserveUrl: true,
    });
};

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
     * sent from an older page state, so it is cancelled and sent again. `visit`
     * replaces the scope reload for the whole coalesced follow-up (ADR-0103).
     * Answers whether a follow-up naming the key is now queued or in flight.
     */
    request(key: string, only: string[], renew?: boolean, visit?: OrielFollowUpVisit): boolean;
    /** Whether a follow-up naming this key is queued or in flight, in any scope. */
    isWaiting(key: string): boolean;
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
    /**
     * Bumped whenever a follow-up finishes, landed, failed or cancelled. A
     * failure brings no page response, so `responses` alone cannot tell a form
     * holding its submit that nothing more is coming (ADR-0103).
     */
    readonly settled: Ref<number>;
    /**
     * The page's one lane for page forms' round trips to the reactive endpoint
     * (the ADR-0048 amendment of 2026-09-24). That endpoint is another path, and
     * Inertia cancels every async request in flight on a visit to another path,
     * so two forms' round trips in flight at once cancel each other: re-asking on
     * each other's responses, two forms did so hundreds of times a second (review
     * finding 1). One leaves at a time, the next only once the last has finished,
     * when a cancel can no longer reach it. `slot` coalesces: a queued round trip
     * for the same owner and slot is replaced by the newer one, which reads its
     * state when it is sent. A null slot never coalesces (a follow-up, whose
     * bookkeeping is its own). `abandon` runs for a queued job that is dropped.
     */
    roundTrip(owner: object, slot: string | null, send: (done: () => void) => void, abandon?: () => void): void;
    /** Drops the owner's queued round trips, all of them or those a filter keeps. */
    forget(owner: object, which?: (slot: string | null) => boolean): void;
}

export const orielDeferredKey: InjectionKey<OrielDeferredRegistry> = Symbol("orielDeferredKey");

export function createOrielDeferredRegistry(): OrielDeferredRegistry {
    const loaded = new Set<string>();
    const attempts = new Map<string, number>();
    const owed = new Set<string>();
    const responses = ref(0);
    const settled = ref(0);
    // One follow-up per scope AND transport: a form's re-evaluation carries that
    // form's state alone, so two forms' sections never share one (review F8).
    const queued = new Map<string, { only: string[]; scope: string; keys: Set<string>; visit?: OrielFollowUpVisit }>();
    const inFlight = new Map<string, { scope: string; keys: Set<string>; visit?: OrielFollowUpVisit; cancel?: () => void; renewed?: boolean }>();
    const transports = new Map<OrielFollowUpVisit, number>();
    let scheduled = false;

    const scopeId = (only: string[]): string => only.join(",");

    function entryId(scope: string, visit: OrielFollowUpVisit | undefined): string {
        if (visit === undefined) {
            return scope;
        }

        if (!transports.has(visit)) {
            transports.set(visit, transports.size + 1);
        }

        return `${scope}#${transports.get(visit)}`;
    }

    function headers(): Record<string, string> {
        return loaded.size === 0
            ? {}
            : { [ORIEL_LOADED_HEADER]: [...loaded].map(encodeURIComponent).join(",") };
    }

    // Per scope: one key may be deferred in the envelope and in a region at once,
    // and each scope's node has to be asked for on its own reload.
    function isWaiting(key: string, scope: string): boolean {
        return [...queued.values(), ...inFlight.values()].some((entry) => entry.scope === scope && entry.keys.has(key));
    }

    function cancel(id: string): void {
        const entry = inFlight.get(id);

        inFlight.delete(id);
        entry?.cancel?.();
    }

    function flush(): void {
        scheduled = false;

        for (const [id, { only, scope, keys, visit }] of queued) {
            const entry: { scope: string; keys: Set<string>; visit?: OrielFollowUpVisit; cancel?: () => void; renewed?: boolean } = { scope, keys, visit };

            inFlight.set(id, entry);

            (visit ?? reload)({
                only,
                headers: headers(),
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

                    settled.value += 1;
                },
            });
        }

        queued.clear();
    }

    function schedule(only: string[], key: string, visit?: OrielFollowUpVisit): void {
        const scope = scopeId(only);
        const id = entryId(scope, visit);
        const entry = queued.get(id) ?? { only, scope, keys: new Set<string>(), visit };

        entry.keys.add(key);
        queued.set(id, entry);
        owed.delete(key);

        if (!scheduled) {
            scheduled = true;
            queueMicrotask(flush);
        }
    }

    const lane: Array<{ owner: object; slot: string | null; send: (done: () => void) => void; abandon?: () => void }> = [];
    let laneBusy = false;

    function pump(): void {
        if (laneBusy) {
            return;
        }

        const job = lane.shift();

        if (job === undefined) {
            return;
        }

        laneBusy = true;

        let finished = false;

        job.send(() => {
            if (finished) {
                return;
            }

            finished = true;

            // A macrotask, so Inertia has taken the finished request out of its
            // stream: a visit started in the same tick would still find it there
            // and cancel it.
            setTimeout(() => {
                laneBusy = false;
                pump();
            }, 0);
        });
    }

    return {
        roundTrip(owner, slot, send, abandon) {
            const queued = slot === null ? -1 : lane.findIndex((job) => job.owner === owner && job.slot === slot);

            if (queued !== -1) {
                lane[queued] = { owner, slot, send, abandon };

                return;
            }

            lane.push({ owner, slot, send, abandon });
            pump();
        },
        forget(owner, which) {
            for (const job of [...lane]) {
                if (job.owner === owner && (which === undefined || which(job.slot))) {
                    lane.splice(lane.indexOf(job), 1);
                    job.abandon?.();
                }
            }
        },
        request(key, only, renew = false, visit) {
            const scope = scopeId(only);

            if (isWaiting(key, scope)) {
                if (!renew) {
                    return true;
                }

                // The follow-up holding this key is re-sent through its own
                // transport, and no other one is touched.
                for (const [id, stale] of [...inFlight]) {
                    if (stale.scope === scope && stale.keys.has(key)) {
                        stale.renewed = true;
                        cancel(id);

                        for (const renewed of stale.keys) {
                            schedule(only, renewed, stale.visit);
                        }
                    }
                }

                return true;
            }

            if ((attempts.get(key) ?? 0) >= MAX_ATTEMPTS) {
                if (isDev()) {
                    console.warn(`[oriel] The server kept withholding the deferred node "${key}" after ${MAX_ATTEMPTS} follow-ups naming it; not asking again.`);
                }

                return false;
            }

            loaded.add(key);
            schedule(only, key, visit);

            return true;
        },
        isWaiting(key) {
            return [...queued.values(), ...inFlight.values()].some((entry) => entry.keys.has(key));
        },
        // Named from then on, however it arrived: a section a hook wrote into is
        // sent unasked (review F4), and the next partial must not withhold it.
        arrived(key) {
            attempts.delete(key);
            owed.delete(key);
            loaded.add(key);
        },
        isOwed: (key) => owed.has(key),
        responses,
        settled,
        responded() {
            responses.value += 1;
        },
        headers,
        supersede(only) {
            if (only === undefined) {
                return;
            }

            const scope = scopeId(only);

            for (const [id, entry] of [...inFlight]) {
                if (entry.scope === scope) {
                    cancel(id);
                }
            }

            for (const [id, entry] of [...queued]) {
                if (entry.scope === scope) {
                    queued.delete(id);
                }
            }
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
