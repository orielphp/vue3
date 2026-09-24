import { onScopeDispose, watch, type Ref } from "vue";
import { router } from "@inertiajs/vue3";
import { activeOrielDeferredRegistry, orielLoadedHeaders } from "@/composables/orielDeferred";
import { orielRegionPropPath } from "@/composables/orielPage";
import { isDev } from "@/protocol";

/**
 * ADR-0059 D2: the client half of a declared polling interval.
 *
 * A widget declares the cadence (v5's literal placement, elected at the
 * checkpoint) and the thing that actually reloads is the ADR-0039 REGION the
 * widget sits in, because a region is the only part of a page a partial reload
 * can address. The server refuses a polling widget placed outside one, so by
 * the time a node reaches here the region always exists.
 *
 * `router.reload({ only })` is an ordinary Inertia visit, so this is outside
 * the non-visit seam by construction, exactly as `Effect::refresh` is.
 *
 * ## Why the stop discipline is ours
 *
 * Read out of the installed `@inertiajs/core` 3.6.1 rather than assumed:
 * `doReload()` hardcodes `async: true`, and `visit.async ? this.asyncRequestStream
 * : this.syncRequestStream` sends async visits to a stream constructed
 * `{ maxConcurrent: Infinity, interruptible: false }`. So reload visits never
 * cancel or de-duplicate each other, unlike a table's `router.get`, which goes
 * to the sync stream at `maxConcurrent: 1, interruptible: true` and self-cancels.
 * A timer on top of that stacks requests against a slow server until it falls
 * over. Every stop below therefore exists here rather than being inherited.
 *
 * ## The four stops, and how each maps onto Livewire's `wire:poll`
 *
 * - **Hidden tab.** Livewire THROTTLES rather than stops: its poll loop drops a
 *   tick only `Math.random() < 0.95` of the time while the tab is in the
 *   background, so roughly one in twenty still fires, and `.keep-alive` opts out
 *   of even that. A background tab here stops completely and resumes on return,
 *   because a 5% leak is a worse contract to document than a clean stop.
 * - **Unmounted region.** Livewire stops when its element is disconnected;
 *   `onScopeDispose` is the same guarantee, and it is what the mutation check
 *   points at.
 * - **In flight.** Livewire cancels a poll action outright when a request for
 *   the same component is already active. Ours is a plain guard, since Inertia
 *   supplies nothing here.
 * - **Errors.** Livewire inspects no status and keeps firing at full rate
 *   forever. Ours backs off, doubling to a cap, and resets on the first success,
 *   so a page left open against a 500 stops hammering it.
 *
 * ## The fifth lever, which is not a stop
 *
 * The four above are stops: each answers "should this tick fire at all". The
 * success ramp is the opposite sign and is listed apart from them for that
 * reason. It never stops a poll and never ends one; it lengthens the gap
 * between ticks while the server keeps answering, to a bounded ceiling, and
 * hands the interval straight back when the reader returns to the tab or the
 * server errors. Livewire has no equivalent in either direction. It comes from
 * the one measured consumer rather than from Filament, which is why it mirrors
 * the consumer's shape (ramp on every success, no change check) rather than inventing
 * a change-detection rule none of the shipped seams can answer cheaply.
 */

/** Doubling starts here and stops at the cap; both are in multiples of the declared interval. */
const BACKOFF_CAP = 8;

/**
 * The success ramp's ceiling, also in multiples of the declared interval.
 *
 * The ramp GROWS LINEARLY where the backoff doubles, and it takes a RUN of
 * successes per step where the backoff moves on every single error. Both
 * asymmetries are deliberate, and the second was arrived at by building the
 * naive mirror first and measuring what it did.
 *
 * Doubling on error is meant to retreat fast, because the server is already
 * failing. Nothing is failing on the success side, so the ramp has to be as
 * gentle as the capability it ports. The one measured consumer is the consumer's
 * `delay += 1000`, uncapped, commented "slowly increase timeout to avoid
 * spamming server": against its own base that is a stretch of roughly a fifth
 * per poll. A ramp that stepped on EVERY success would stretch by a WHOLE
 * declared interval the first time the server answered, which is a doubling,
 * and is the smallest step this tick-multiplier machinery can express. That
 * form was written, and it broke three existing assertions about the declared
 * cadence. That is the measurement rather than a style objection: a freshly
 * loaded dashboard would never have polled twice in a row at the rate it asked
 * for. Spreading one step across a run of successes is how the same machinery
 * says "a fifth" instead of "double".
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
 * One timer per REGION rather than one per widget, and it runs at the shortest
 * interval any mounted widget in that region declared.
 *
 * This is the sub-question the D2 verdict left open, defaulted and recorded: a
 * reload refreshes the whole region whatever asked for it, so a second timer
 * would fetch the same payload twice, and taking the minimum is the shortest
 * cadence any of them asked for.
 *
 * THE PARENTHESIS THIS REPLACES SAID "it refreshes at least as often as it
 * declared", AND THAT IS NO LONGER TRUE (2026-09-08, the success ramp). It was
 * already only true of a healthy server, since the error backoff has always
 * stretched the interval up to eightfold; the ramp makes it untrue of a healthy
 * one too. The honest statement is that the declared interval is the FLOOR on
 * how often a region is fetched, never a guarantee of how often it is, and both
 * multipliers are bounded and both reset.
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
 * The effective number of declared intervals between two requests.
 *
 * The two multipliers are held apart rather than folded into one counter,
 * because they answer different questions and each resets the other: the
 * backoff says "the server is failing, retreat", the ramp says "nothing is
 * urgent here, relax". Taking the larger means a server that starts erroring
 * during a long quiet stretch still retreats at the backoff's rate rather than
 * at the ramp's.
 */
function stride(poll: RegionPoll): number {
    return Math.max(poll.backoff, poll.ramp);
}

const polls = new Map<string, RegionPoll>();

/** Whether the document is currently visible. Guarded for a non-DOM test environment. */
function visible(): boolean {
    return typeof document === "undefined" || document.visibilityState === "visible";
}

function fire(name: string, poll: RegionPoll): void {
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

    // Both multipliers are expressed as skipped ticks rather than as a second
    // timer, so there is one interval per region no matter what the server is
    // doing or how long it has been quiet.
    if (poll.skipped < stride(poll) - 1) {
        poll.skipped += 1;

        return;
    }

    poll.skipped = 0;
    poll.inFlight = true;

    router.reload({
        only: [orielRegionPropPath(name)],
        // A tick re-renders the region, so it names what is loaded there or a
        // loaded deferred node would fall back to its loader (ADR-0099).
        ...orielLoadedHeaders(activeOrielDeferredRegistry()),
        // A tick is async and nothing supersedes it, so one sent before a sort
        // can land after it; Inertia would then write the tick's older URL.
        // The same rule as a deferred follow-up (ADR-0099 delta 5).
        preserveUrl: true,
        onCancelToken: (token) => {
            poll.cancel = token.cancel;
        },
        onSuccess: () => {
            poll.backoff = 1;
            // Ramps on EVERY success with no change check. That is not a
            // shortcut around change detection, it is the capability the one
            // measured consumer actually has: the consumer ramps unconditionally, and
            // the reading that a ramp fires only when a poll "returns nothing
            // new" was this project's own refinement rather than a fact the
            // consumer forces. Reading the payload to decide would be a
            // different feature, priced separately.
            poll.settled += 1;

            if (poll.settled >= RAMP_AFTER) {
                poll.settled = 0;
                poll.ramp = Math.min(poll.ramp + 1, RAMP_CAP);
            }
        },
        onError: () => {
            poll.backoff = Math.min(poll.backoff * 2, BACKOFF_CAP);
            poll.ramp = 1;
            poll.settled = 0;
        },
        onFinish: () => {
            poll.inFlight = false;
            poll.cancel = undefined;
        },
    });
}

function schedule(name: string, poll: RegionPoll): void {
    const shortest = Math.min(...poll.subscribers.values());

    if (poll.timer !== undefined && shortest === poll.interval) {
        return;
    }

    if (poll.timer !== undefined) {
        clearInterval(poll.timer);
    }

    poll.interval = shortest;
    poll.timer = setInterval(() => fire(name, poll), shortest);
}

function release(name: string, poll: RegionPoll, id: symbol): void {
    poll.subscribers.delete(id);

    if (poll.subscribers.size > 0) {
        schedule(name, poll);

        return;
    }

    if (poll.timer !== undefined) {
        clearInterval(poll.timer);
        poll.timer = undefined;
    }

    polls.delete(name);
}

/**
 * Subscribes a widget's declared interval to its region's timer for as long as
 * the widget is mounted.
 *
 * @param region The enclosing region's name, or undefined outside one.
 * @param interval Milliseconds, or undefined when the widget declares no poll.
 */
export function useOrielPoll(region: string | undefined, interval: Ref<number | undefined>): PollController {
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

        if (ms === undefined || region === undefined) {
            if (ms !== undefined && isDev()) {
                // Unreachable through the builders, which refuse this at
                // serialization; reachable through a hand-written envelope,
                // and silence there would be the inert control again.
                console.warn("[oriel] Ignoring a polling interval on a widget that is not inside a region; there is nothing for it to reload.");
            }

            return;
        }

        name = region;

        const poll = polls.get(region) ?? {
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
        polls.set(region, poll);
        schedule(region, poll);
    }

    watch(interval, attach, { immediate: true });

    // A hidden tab stops rather than throttling. The listener is per
    // subscriber and idempotent: firing on return resets the skip counter so
    // the next tick is not swallowed by a stale stride.
    //
    // It drops the RAMP as well, and that is the reset the ramp most needs. A
    // reader who comes back to a tab is the one moment we know the data is
    // being looked at, so a region that had relaxed to a quarter of its rate
    // while nobody was watching answers at its declared rate again.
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
 * A state visit in a polled region supersedes that region's poll: the tick in
 * flight is cancelled and no new tick fires until the visit finishes. Returns
 * the release, which the visit calls when it does.
 *
 * `preserveUrl` alone kept the address bar and not the rows. A tick is async,
 * so a sort or a page change in the same region never cancelled it, and its
 * response, built from the older URL, landed after the visit's and put the
 * older rows back (confirmed by execution, ADR-0100's filed sibling). This is
 * the rule a deferred follow-up already follows, `supersede(only)` (ADR-0099
 * delta 5), and a tick is the same kind of request.
 *
 * @param only The visit's partial scope; a visit with none supersedes no poll.
 */
export function supersedeOrielPolls(only: string[] | undefined): () => void {
    if (only === undefined) {
        return () => {};
    }

    const superseded = [...polls.entries()]
        .filter(([name]) => only.includes(orielRegionPropPath(name)))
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

/** Test seam: the regions currently polling, and at what interval. */
export function activeOrielPolls(): Record<string, number> {
    const active: Record<string, number> = {};

    for (const [name, poll] of polls) {
        active[name] = poll.interval;
    }

    return active;
}
