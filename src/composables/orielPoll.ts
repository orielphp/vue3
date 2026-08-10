import { onScopeDispose, watch, type Ref } from "vue";
import { router } from "@inertiajs/vue3";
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
 */

/** Doubling starts here and stops at the cap; both are in multiples of the declared interval. */
const BACKOFF_CAP = 8;

interface PollController {
    /** Whether a reload this composable started is outstanding. Exposed for tests. */
    readonly inFlight: boolean;
    /** The current backoff multiplier: 1 while healthy. Exposed for tests. */
    readonly backoff: number;
    stop(): void;
}

/**
 * One timer per REGION rather than one per widget, and it runs at the shortest
 * interval any mounted widget in that region declared.
 *
 * This is the sub-question the D2 verdict left open, defaulted and recorded: a
 * reload refreshes the whole region whatever asked for it, so a second timer
 * would fetch the same payload twice, and taking the minimum keeps every
 * widget's own promise (it refreshes at least as often as it declared).
 */
interface RegionPoll {
    subscribers: Map<symbol, number>;
    timer: ReturnType<typeof setInterval> | undefined;
    interval: number;
    inFlight: boolean;
    backoff: number;
    /** Ticks skipped so far under the current backoff. */
    skipped: number;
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

    // The in-flight guard Inertia does not supply for an async visit.
    if (poll.inFlight) {
        return;
    }

    // Backoff is expressed as skipped ticks rather than as a second timer, so
    // there is one interval per region no matter what the server is doing.
    if (poll.skipped < poll.backoff - 1) {
        poll.skipped += 1;

        return;
    }

    poll.skipped = 0;
    poll.inFlight = true;

    router.reload({
        only: [orielRegionPropPath(name)],
        onSuccess: () => {
            poll.backoff = 1;
        },
        onError: () => {
            poll.backoff = Math.min(poll.backoff * 2, BACKOFF_CAP);
        },
        onFinish: () => {
            poll.inFlight = false;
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
            skipped: 0,
        };

        poll.subscribers.set(id, ms);
        polls.set(region, poll);
        schedule(region, poll);
    }

    watch(interval, attach, { immediate: true });

    // A hidden tab stops rather than throttling. The listener is per
    // subscriber and idempotent: firing on return simply resets the skip
    // counter so the next tick is not swallowed by a stale backoff.
    function onVisibility(): void {
        if (name === undefined) {
            return;
        }

        const poll = polls.get(name);

        if (poll !== undefined && visible()) {
            poll.skipped = poll.backoff - 1;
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
        stop: detach,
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
