import type { GlobalEvent, ReloadOptions } from "@inertiajs/core";
import { router } from "@inertiajs/vue3";
import { hasInjectionContext, inject, ref, type InjectionKey, type Ref } from "vue";
import { orielEnvelopePropKey, orielRegionNameKey, orielRegionPropPath } from "@/composables/orielPage";
import { isDev } from "@/protocol";

/** The header the page reads its loaded set from, matching `Page::LOADED_HEADER` in core. */
export const ORIEL_LOADED_HEADER = "X-Oriel-Loaded";

/**
 * Marks a read the renderer starts on its own (a follow-up, a poll, a refresh), which core keeps
 * neutral to the session: it neither delivers nor ages a flash and writes nothing back over a
 * concurrent write (`SkipUnchangedSessionWrite::BACKGROUND_HEADER`, ADR-0163 amendment 3).
 */
export const ORIEL_BACKGROUND_HEADER = "X-Oriel-Background";

/**
 * Marks a request that draws something the page has not drawn yet: `1` for a region, or the keys
 * of the deferred nodes it asks for. A table that remembers its state in the session restores only
 * into such a first fetch, never into one already on screen (a poll, a reload).
 */
export const ORIEL_MOUNT_HEADER = "X-Oriel-Mount";

/**
 * The `before` listener `OrielPage` registers, so core never guesses (ADR-0163 amendment 6): every
 * visit carries the marker, `1` for Inertia's own deferred load and `0` for anything unmarked, which
 * is a visit the reader made. `WhenVisible` and the renderer's own reads set `1` themselves.
 * `deferredProps` is typed internal by Inertia; `backgroundMarker.test.ts` pins it.
 */
export function markOrielVisit(event: GlobalEvent<"before">): void {
    const visit = event.detail.visit as typeof event.detail.visit & { deferredProps?: boolean };

    if (visit.headers[ORIEL_BACKGROUND_HEADER] === undefined) {
        visit.headers = {
            ...visit.headers,
            [ORIEL_BACKGROUND_HEADER]: visit.deferredProps === true ? "1" : "0",
            ...(visit.deferredProps === true ? { [ORIEL_MOUNT_HEADER]: "1" } : {}),
        };
    }
}

const followUps = new Set<() => void>();
let leaving: (() => void) | undefined;

const withoutHash = (url: URL): string => url.href.split("#")[0]!;

function cancelFollowUpsLeaving(event: GlobalEvent<"start">): void {
    const visit = event.detail.visit;
    const page = new URL(window.location.href);
    const partial = visit.only.length > 0 || visit.except.length > 0 || visit.reset.length > 0;
    const samePage = partial ? visit.url.origin === page.origin && visit.url.pathname === page.pathname : withoutHash(visit.url) === withoutHash(page);

    if (!visit.prefetch && !samePage) {
        [...followUps].forEach((followUp) => followUp());
    }
}

/**
 * Inertia before 3.10 cancelled, when a visit started that left the page (another path, or for a
 * full visit another query), the async requests aimed at that page; 3.10 (inertiajs/inertia#3333
 * and #3344) waits until that visit replaces the page, so an action or a reactive post answering
 * with the same page no longer cancels a follow-up sent before it, whose older answer then lands
 * after. The renderer keeps the old rule for its own async reloads (deferred follow-ups, polls,
 * region refreshes and retries) on every version: this wraps one's options so a starting visit
 * that leaves the page cancels it. An application's own async requests follow its Inertia's rule.
 */
export function orielFollowUp(options: ReloadOptions): ReloadOptions {
    let cancel: (() => void) | undefined;

    return {
        ...options,
        onCancelToken: (token) => {
            cancel = token.cancel;
            followUps.add(cancel);
            leaving ??= router.on("start", cancelFollowUpsLeaving);
            options.onCancelToken?.(token);
        },
        onFinish: (visit) => {
            if (cancel !== undefined) {
                followUps.delete(cancel);
            }

            options.onFinish?.(visit);
        },
    };
}

/** The headers of a background read: the loaded set and the marker. */
export function orielBackgroundHeaders(registry: OrielDeferredRegistry | undefined): Record<string, string> {
    return { ...registry?.headers(), [ORIEL_BACKGROUND_HEADER]: "1" };
}

/**
 * How many follow-ups naming one node may land without it arriving before the registry stops
 * asking. Reaching it means the server withholds a key the renderer names, a bug, and without a
 * ceiling it would loop requests against the server. A failed follow-up is not counted, so a
 * container still retries on every re-entry, as v5's does.
 */
const MAX_ATTEMPTS = 3;

/**
 * How a follow-up reaches the server. The default reloads the scope; a form whose state decides
 * what its withheld content holds sends its reactive re-evaluation instead, so the content is
 * built against the reader's entries. The registry hands over the scope, the loaded set and its
 * bookkeeping callbacks, and the visit must pass every one through.
 */
export type OrielFollowUpVisit = (options: {
    only: string[];
    keys: string[];
    headers: Record<string, string>;
    onCancelToken: (token: { cancel: () => void }) => void;
    onCancel: () => void;
    onBeforeUpdate: () => void;
    onFinish: () => void;
}) => void;

const reload: OrielFollowUpVisit = (options) => {
    // Async, so it never interrupts a visit the reader started, with the table visit's failure
    // posture: Inertia's own error handling, the node left on its loader.
    router.reload(orielFollowUp({
        ...options,
        headers: { ...options.headers, [ORIEL_BACKGROUND_HEADER]: "1", [ORIEL_MOUNT_HEADER]: options.keys.map(encodeURIComponent).join(",") },
        // The errors bag rides every partial; see orielTableState.
        preserveErrors: true,
        // Inertia writes a response's URL on arrival, so a follow-up landing after a newer visit
        // (another scope's sort) would take that visit's query off the address bar; a follow-up
        // never moves the URL.
        preserveUrl: true,
    }));
};

/**
 * The page-level memory of which deferred nodes the renderer has loaded or is asking for. v5
 * keeps it on its Livewire component; a stateless Inertia server cannot, so the renderer
 * keeps and sends it.
 */
export interface OrielDeferredRegistry {
    /**
     * Asks for a withheld node: its key joins the loaded set and one follow-up is queued for its
     * scope, shared by every node asking in the same tick. `renew` is for a node seeing a fresh
     * withheld response while its follow-up is in flight: that follow-up was sent from an older
     * page state, so it is cancelled and resent. `visit` replaces the scope reload for the whole
     * coalesced follow-up. Answers whether a follow-up naming the key is now queued or in flight.
     */
    request(key: string, only: string[], renew?: boolean, visit?: OrielFollowUpVisit): boolean;
    /** Whether a follow-up naming this key is queued or in flight, in any scope. */
    isWaiting(key: string): boolean;
    /** A node has arrived, which clears its attempt count. */
    arrived(key: string): void;
    /**
     * The headers every partial of this page sends so nothing loaded is withheld again; nothing
     * while no deferred node exists.
     */
    headers(): Record<string, string>;
    /**
     * A same-scope visit carrying the loaded set is starting, and its response fills every key the
     * follow-up in flight would, so that follow-up is cancelled; its older response would
     * otherwise land after and restore the old state (Inertia applies an async response on any
     * same-path page).
     */
    supersede(only: string[] | undefined): void;
    /**
     * Whether a follow-up naming this key was cancelled before landing, by Inertia (a visit
     * leaving the path cancels the async requests aimed at that path) or by a supersede whose
     * visit never answered. A still-withheld node asks again at the next response while its key
     * is owed. A follow-up that failed leaves nothing owed: that node waits for the next visit.
     */
    isOwed(key: string): boolean;
    /**
     * Bumped on every page response by `OrielPage`. Inertia keeps a prop's old object when the new
     * one is deep-equal, so a node's own props cannot tell it a response arrived; this can.
     */
    readonly responses: Ref<number>;
    responded(): void;
    /**
     * Bumped whenever a follow-up finishes, landed, failed or cancelled. A failure brings no page
     * response, so `responses` alone cannot tell a form holding its submit that nothing more is
     * coming.
     */
    readonly settled: Ref<number>;
    /**
     * The page's one lane for page forms' round trips to the reactive endpoint: one leaves at a
     * time, the next only once the last finished. That endpoint is another path, which Inertia
     * before 3.7 (still inside the `^3` peer range) cancelled on any visit elsewhere, so two forms'
     * round trips in flight at once cancelled each other and re-asked endlessly. `slot` coalesces:
     * a queued round trip for the same owner and slot is replaced by the newer one, which reads its
     * state when sent. A null slot never coalesces (a follow-up has its own bookkeeping). `abandon`
     * runs for a dropped queued job.
     */
    roundTrip(owner: object, slot: string | null, send: (done: () => void) => void, abandon?: () => void): void;
    /** Drops the owner's queued round trips, all or those a filter keeps. */
    forget(owner: object, which?: (slot: string | null) => boolean): void;
}

export const orielDeferredKey: InjectionKey<OrielDeferredRegistry> = Symbol("orielDeferredKey");

export function createOrielDeferredRegistry(): OrielDeferredRegistry {
    const loaded = new Set<string>();
    const attempts = new Map<string, number>();
    const owed = new Set<string>();
    const responses = ref(0);
    const settled = ref(0);
    // One follow-up per scope and transport: a form's re-evaluation carries that form's state
    // alone, so two forms' sections never share one.
    const queued = new Map<string, { only: string[]; scope: string; keys: Set<string>; visit?: OrielFollowUpVisit }>();
    // An entry whose answer is being applied is `landing` until it finishes: it still holds its keys
    // against a plain ask, since a node may ask again before the page swaps, but no longer against a
    // renew, which is that answer withholding the key once more.
    const inFlight = new Map<string, { scope: string; keys: Set<string>; visit?: OrielFollowUpVisit; cancel?: () => void; renewed?: boolean; landing?: boolean }>();
    const transports = new Map<OrielFollowUpVisit, number>();
    let scheduled = false;
    const lane: Array<{ owner: object; slot: string | null; send: (done: () => void) => void; abandon?: () => void }> = [];
    let laneBusy = false;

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

    // Per scope: one key may be deferred in the envelope and in a region at once, and each scope's
    // node must be asked for on its own reload.
    function isWaiting(key: string, scope: string, landing: boolean): boolean {
        return [...queued.values(), ...inFlight.values()].some((entry) => entry.scope === scope && entry.keys.has(key) && (landing || !("landing" in entry && entry.landing === true)));
    }

    function cancel(id: string): void {
        const entry = inFlight.get(id);

        inFlight.delete(id);
        entry?.cancel?.();
    }

    function flush(): void {
        scheduled = false;

        for (const [id, { only, scope, keys, visit }] of queued) {
            const entry: { scope: string; keys: Set<string>; visit?: OrielFollowUpVisit; cancel?: () => void; renewed?: boolean; landing?: boolean } = { scope, keys, visit };

            inFlight.set(id, entry);

            (visit ?? reload)({
                only,
                keys: [...keys],
                headers: headers(),
                onCancelToken: (token) => {
                    entry.cancel = token.cancel;
                },
                // A renew resends its keys at once; any other cancel leaves them owed, so the next
                // response asks again.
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
                // Before the page updates, so a node reading its own arrival never mistakes this
                // response for a newer visit's and renews.
                onBeforeUpdate: () => {
                    entry.landing = true;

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

            // A macrotask, so Inertia has removed the finished request from its stream: a visit
            // started in the same tick would still find and cancel it.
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

            if (isWaiting(key, scope, !renew)) {
                if (!renew) {
                    return true;
                }

                // The follow-up holding this key is resent through its own transport, and no other
                // is touched.
                for (const [id, stale] of [...inFlight]) {
                    if (stale.scope === scope && stale.keys.has(key) && stale.landing !== true) {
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
            return [...queued.values(), ...inFlight.values()].some((entry) => entry.keys.has(key) && !("landing" in entry && entry.landing === true));
        },
        // Named from then on, however it arrived: a section a hook wrote into is sent unasked, and
        // the next partial must not withhold it.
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
 * Makes a page's registry reachable from a host-mounted component outside the page tree, where
 * `OrielModalHost` lives and whose region refresh must carry the loaded set too. Returns the undo
 * for the page's unmount.
 */
export function activateOrielDeferredRegistry(registry: OrielDeferredRegistry): () => void {
    active = registry;

    return () => {
        if (active === registry) {
            active = undefined;
        }
    };
}

/** The page registry a host-mounted component reaches, when a page is mounted. */
export function activeOrielDeferredRegistry(): OrielDeferredRegistry | undefined {
    return active;
}

/**
 * The page's registry, or undefined for a node mounted outside any `OrielPage`, which has no scope
 * to reload and so cannot defer.
 */
export function useOrielDeferredRegistry(): OrielDeferredRegistry | undefined {
    return hasInjectionContext() ? inject(orielDeferredKey, undefined) : undefined;
}

/**
 * The visit option carrying the loaded set, spread into a partial's options. Empty while nothing
 * is deferred, so partials on a page without deferred nodes are unchanged.
 */
export function orielLoadedHeaders(registry: OrielDeferredRegistry | undefined): { headers?: Record<string, string> } {
    const headers = registry?.headers() ?? {};

    return Object.keys(headers).length === 0 ? {} : { headers };
}

/**
 * What a follow-up from this position reloads: the enclosing region's prop, or the envelope, as
 * for a table's state visit.
 */
export function useOrielReloadScope(): string[] | undefined {
    if (!hasInjectionContext()) {
        return undefined;
    }

    const region = inject(orielRegionNameKey, undefined);

    if (region !== undefined) {
        return [orielRegionPropPath(region)];
    }

    const prop = inject(orielEnvelopePropKey, undefined);

    return prop === undefined ? undefined : [prop];
}
