import { onScopeDispose, watch, type Ref } from "vue";
import { router } from "@inertiajs/vue3";
import { activeOrielDeferredRegistry, orielBackgroundHeaders, orielFollowUp } from "@/composables/orielDeferred";
import { orielRegionPropPath } from "@/composables/orielPage";
import { isDev } from "@/protocol";

/**
 * The client half of a declared polling interval. A widget declares the cadence, and what reloads
 * is the region it sits in, since a region is the only part of a page a partial reload can
 * address. The server refuses a polling widget outside a region.
 *
 * Inertia sends reload visits on an async stream that never cancels or de-duplicates them, so a
 * bare timer would stack requests against a slow server. Every stop here exists for that reason. A
 * hidden tab stops polling and resumes on return, where Livewire only throttles and still fires
 * about one tick in twenty. An unmounted region stops on scope dispose. A tick in flight blocks
 * the next, since Inertia supplies no guard. A failed tick (a 5xx or a dropped connection, which Inertia
 * routes to onHttpException and onNetworkError, not onError) backs off, doubling to a cap and
 * resetting on the first success, where Livewire keeps firing at full rate.
 *
 * The success ramp is not a stop. It lengthens the gap between ticks while the server keeps
 * answering, to a bounded ceiling, and resets when the reader returns to the tab or the server
 * errors.
 */

/** Doubling starts here and stops at the cap; both are in multiples of the declared interval. */
const BACKOFF_CAP = 8;

/**
 * The success ramp's ceiling, in multiples of the declared interval. The ramp grows linearly and
 * steps once per run of successes, where the backoff doubles on every error: retreat fast from a
 * failing server, relax slowly from a healthy one. Stepping on every success would double the
 * interval on the first answer, so a freshly loaded dashboard would never poll twice at its
 * declared rate.
 */
const RAMP_CAP = 4;

/** Consecutive successes per ramp step. See RAMP_CAP for why this is not 1. */
const RAMP_AFTER = 4;

interface PollController {
    /** Whether a reload this composable started is outstanding. Exposed for tests. */
    readonly inFlight: boolean;
    /** The current backoff multiplier: 1 while healthy. Exposed for tests. */
    readonly backoff: number;
    /** The current success ramp multiplier: 1 at rest. Exposed for tests. */
    readonly ramp: number;
    stop(): void;
}

/**
 * One timer per region, running at the shortest interval any mounted widget in it declared: a
 * reload refreshes the whole region whatever asked, so a second timer would fetch the same payload
 * twice. The declared interval is the shortest gap between fetches, not a guarantee of the gap;
 * the backoff and the ramp both stretch it, both bounded, and both reset.
 */
interface RegionPoll {
    subscribers: Map<symbol, number>;
    timer: ReturnType<typeof setInterval> | undefined;
    interval: number;
    inFlight: boolean;
    backoff: number;
    /** The success ramp multiplier: 1 at rest, growing while the server keeps answering. */
    ramp: number;
    /** Consecutive successes since the last ramp step. */
    settled: number;
    /** Ticks skipped so far under the current stride. */
    skipped: number;
    /** Cancels the tick in flight, once Inertia hands over its token. */
    cancel: (() => void) | undefined;
    /** State visits in this region still in flight; no tick fires while any is. */
    held: number;
}

/**
 * The effective number of declared intervals between two requests. The multipliers are held apart
 * because each resets the other, and taking the larger means a server that starts erroring during
 * a quiet stretch retreats at the backoff's rate.
 */
function stride(poll: RegionPoll): number {
    return Math.max(poll.backoff, poll.ramp);
}

const polls = new Map<string, RegionPoll>();

/** Whether the document is currently visible. Guarded for a non-DOM test environment. */
function visible(): boolean {
    return typeof document === "undefined" || document.visibilityState === "visible";
}

function fire(path: string, poll: RegionPoll): void {
    if (!visible()) {
        return;
    }

    // A tick fired during a state visit in this region reads the older URL, so
    // it would land the older rows after the visit's own (see supersedeOrielPolls).
    if (poll.held > 0) {
        return;
    }

    // The in-flight guard Inertia does not supply for an async visit.
    if (poll.inFlight) {
        return;
    }

    // Both multipliers skip ticks rather than run a second timer, so each region has one interval.
    if (poll.skipped < stride(poll) - 1) {
        poll.skipped += 1;

        return;
    }

    poll.skipped = 0;
    poll.inFlight = true;

    router.reload(orielFollowUp({
        only: [path],
        // A tick re-renders the region, so it names what is loaded there, or a loaded deferred
        // node would fall back to its loader. It is a background read, whose answer carries no
        // errors, so it keeps the ones on screen.
        headers: orielBackgroundHeaders(activeOrielDeferredRegistry()),
        preserveErrors: true,
        // A tick is async and nothing supersedes it, so one sent before a sort can land after it,
        // and Inertia would then write the tick's older URL.
        preserveUrl: true,
        onCancelToken: (token) => {
            poll.cancel = token.cancel;
        },
        onSuccess: () => {
            poll.backoff = 1;
            // Ramps on every success with no change check; deciding from the payload would be a
            // different feature.
            poll.settled += 1;

            if (poll.settled >= RAMP_AFTER) {
                poll.settled = 0;
                poll.ramp = Math.min(poll.ramp + 1, RAMP_CAP);
            }
        },
        // A failing server reaches these two, never onError, which Inertia runs for validation
        // errors only. False keeps Inertia's error dialog off a background tick.
        onHttpException: () => backOff(poll),
        onNetworkError: () => backOff(poll),
        onFinish: () => {
            poll.inFlight = false;
            poll.cancel = undefined;
        },
    }));
}

function backOff(poll: RegionPoll): false {
    poll.backoff = Math.min(poll.backoff * 2, BACKOFF_CAP);
    poll.ramp = 1;
    poll.settled = 0;

    return false;
}

function schedule(path: string, poll: RegionPoll): void {
    const shortest = Math.min(...poll.subscribers.values());

    if (poll.timer !== undefined && shortest === poll.interval) {
        return;
    }

    if (poll.timer !== undefined) {
        clearInterval(poll.timer);
    }

    poll.interval = shortest;
    poll.timer = setInterval(() => fire(path, poll), shortest);
}

function release(path: string, poll: RegionPoll, id: symbol): void {
    poll.subscribers.delete(id);

    if (poll.subscribers.size > 0) {
        schedule(path, poll);

        return;
    }

    if (poll.timer !== undefined) {
        clearInterval(poll.timer);
        poll.timer = undefined;
    }

    polls.delete(path);
}

/** Reloads in flight by prop, each remembering whether another request arrived meanwhile. */
const reloads = new Map<string, { dirty: boolean }>();

/**
 * One background reload of a shared prop now, for a push (a socket event) rather than a timer, with
 * the same request options as a poll tick. Requests that arrive while one is in flight collapse
 * into one more, sent when it finishes, so a burst of events costs two requests at most.
 *
 * shortcut: does not look at a poll's own in flight tick on the same prop, so a push and a tick can
 * overlap once, upgrade if a host sees duplicate bell requests.
 */
export function reloadOrielProp(prop: string): void {
    const running = reloads.get(prop);

    if (running !== undefined) {
        running.dirty = true;

        return;
    }

    const state = { dirty: false };
    reloads.set(prop, state);

    router.reload(orielFollowUp({
        only: [prop],
        headers: orielBackgroundHeaders(activeOrielDeferredRegistry()),
        preserveErrors: true,
        preserveUrl: true,
        onFinish: () => {
            reloads.delete(prop);

            if (state.dirty) {
                reloadOrielProp(prop);
            }
        },
    }));
}

/**
 * Subscribes a widget's declared interval to its region's timer for as long as
 * the widget is mounted.
 *
 * @param region The enclosing region's name, or undefined outside one.
 * @param interval Milliseconds, or undefined when the widget declares no poll.
 */
export function useOrielPoll(region: string | undefined, interval: Ref<number | undefined>): PollController {
    return pollProp(region === undefined ? undefined : orielRegionPropPath(region), interval);
}

/**
 * Polls one shared page prop rather than a region, at the server's interval: the shell's database
 * notifications (core ADR-0169), with the same stops and background marking as a region.
 */
export function useOrielPropPoll(prop: string, interval: Ref<number | undefined>): PollController {
    return pollProp(prop, interval);
}

function pollProp(path: string | undefined, interval: Ref<number | undefined>): PollController {
    const id = Symbol("oriel-poll");
    let name: string | undefined;

    function detach(): void {
        if (name === undefined) {
            return;
        }

        const poll = polls.get(name);

        if (poll !== undefined) {
            release(name, poll, id);
        }

        name = undefined;
    }

    function attach(ms: number | undefined): void {
        detach();

        if (ms === undefined || path === undefined) {
            if (ms !== undefined && isDev()) {
                // Unreachable through the builders, which refuse this at
                // serialization; reachable through a hand-written envelope,
                // and silence there would be the inert control again.
                console.warn("[oriel] Ignoring a polling interval on a widget that is not inside a region; there is nothing for it to reload.");
            }

            return;
        }

        name = path;

        const poll = polls.get(path) ?? {
            subscribers: new Map<symbol, number>(),
            timer: undefined,
            interval: ms,
            inFlight: false,
            backoff: 1,
            ramp: 1,
            settled: 0,
            skipped: 0,
            cancel: undefined,
            held: 0,
        };

        poll.subscribers.set(id, ms);
        polls.set(path, poll);
        schedule(path, poll);
    }

    watch(interval, attach, { immediate: true });

    // A hidden tab stops rather than throttling. The listener is per subscriber and idempotent. On
    // return it resets the skip counter, so a stale stride cannot swallow the next tick, and drops
    // the ramp, since a returning reader is the one moment the data is known to be watched.
    function onVisibility(): void {
        if (name === undefined) {
            return;
        }

        const poll = polls.get(name);

        if (poll !== undefined && visible()) {
            poll.ramp = 1;
            poll.settled = 0;
            poll.skipped = stride(poll) - 1;
        }
    }

    if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibility);
    }

    onScopeDispose(() => {
        if (typeof document !== "undefined") {
            document.removeEventListener("visibilitychange", onVisibility);
        }

        detach();
    });

    return {
        get inFlight(): boolean {
            return name !== undefined && (polls.get(name)?.inFlight ?? false);
        },
        get backoff(): number {
            return name !== undefined ? (polls.get(name)?.backoff ?? 1) : 1;
        },
        get ramp(): number {
            return name !== undefined ? (polls.get(name)?.ramp ?? 1) : 1;
        },
        stop: detach,
    };
}

/**
 * A state visit in a polled region supersedes that region's poll: the tick in flight is cancelled
 * and no new tick fires until the visit finishes. Returns the release, which the visit calls when
 * it does.
 *
 * `preserveUrl` alone kept the address bar but not the rows: a tick built from the older URL could
 * land after the visit and put the older rows back. A deferred follow-up follows the same rule.
 *
 * @param only The visit's partial scope; a visit with none supersedes no poll.
 */
export function supersedeOrielPolls(only: string[] | undefined): () => void {
    if (only === undefined) {
        return () => {};
    }

    const superseded = [...polls.entries()]
        .filter(([path]) => only.includes(path))
        .map(([, poll]) => poll);

    for (const poll of superseded) {
        poll.cancel?.();
        poll.held += 1;
    }

    return () => {
        for (const poll of superseded) {
            poll.held = Math.max(0, poll.held - 1);
        }
    };
}

/** Test seam: the prop paths currently polling, and at what interval. */
export function activeOrielPolls(): Record<string, number> {
    const active: Record<string, number> = {};

    for (const [path, poll] of polls) {
        active[path] = poll.interval;
    }

    return active;
}
