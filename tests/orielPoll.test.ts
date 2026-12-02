import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, nextTick, provide, ref } from "vue";
import { orielRegionsKey } from "@/composables/orielPage";
import { mount } from "@vue/test-utils";
import { installConsoleGuard } from "./console-guard";

const hoisted = vi.hoisted(() => ({
    reload: vi.fn<(options: Record<string, unknown>) => void>(),
}));

vi.mock("@inertiajs/vue3", () => ({ router: { reload: hoisted.reload, on: () => () => undefined } }));

const { activeOrielPolls, supersedeOrielPolls, useOrielPoll } = await import("@/composables/orielPoll");

const spies = installConsoleGuard();

/**
 * The poll is a request on a timer, so the request is the property under test rather than any DOM:
 * the server produces an identical page whether the client polled or not.
 *
 * Its stop conditions cannot be inherited: `router.reload` is `async: true`, which Inertia routes
 * to a stream configured `{ maxConcurrent: Infinity, interruptible: false }`, so nothing upstream
 * de-duplicates or cancels a stacked poll.
 */
const mounted: Array<{ unmount(): void }> = [];

function mountPoller(region: string | undefined, interval: number | undefined) {
    const value = ref(interval);

    const wrapper = mount(
        defineComponent({
            setup() {
                useOrielPoll(region, value);

                return () => h("div");
            },
        }),
    );

    mounted.push(wrapper);

    return { wrapper, value };
}

/**
 * Resolves a reload through the callback Inertia v3 really runs for the outcome: `onSuccess`, a
 * non-422 status's `onHttpException` (a 500, a 503) or a dead connection's `onNetworkError`.
 * `onError` is Inertia's validation callback, which a failing server never reaches; the routing is
 * pinned against the real core router in tests/inertiaCancelContract.test.ts. Returns what each
 * failure callback answered, since `false` is what keeps Inertia's error dialog off a tick.
 */
function settle(outcome: "success" | "error" | "offline" = "success"): unknown[] {
    const answers: unknown[] = [];

    for (const [options] of hoisted.reload.mock.calls) {
        const handlers = options as { onSuccess?: () => void; onHttpException?: (response: unknown) => unknown; onNetworkError?: (error: Error) => unknown; onFinish?: () => void };

        if (outcome === "success") {
            handlers.onSuccess?.();
        } else if (outcome === "error") {
            answers.push(handlers.onHttpException?.({ status: 500, data: "", headers: {} }));
        } else {
            answers.push(handlers.onNetworkError?.(new Error("offline")));
        }

        handlers.onFinish?.();
    }

    hoisted.reload.mockClear();

    return answers;
}

describe("useOrielPoll", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        hoisted.reload.mockClear();

        // The registry is module state, so a leak in one test would silently
        // change the next one's answer. Asserting it empty HERE makes any leak
        // fail at its own boundary rather than three tests later.
        expect(activeOrielPolls()).toEqual({});
    });

    afterEach(() => {
        while (mounted.length > 0) {
            mounted.pop()?.unmount();
        }

        vi.useRealTimers();
    });

    it("installs no timer at all when nothing declares an interval", () => {
        const { wrapper } = mountPoller("live", undefined);

        vi.advanceTimersByTime(60_000);

        expect(activeOrielPolls()).toEqual({});
        expect(hoisted.reload).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    it("never moves the address bar, since a tick can land after a newer visit", () => {
        const { wrapper } = mountPoller("live", 5000);

        vi.advanceTimersByTime(5000);

        expect((hoisted.reload.mock.calls[0]![0] as { preserveUrl?: boolean }).preserveUrl).toBe(true);

        wrapper.unmount();
    });

    // A tick is a background read: the server keeps it off the session and its answer carries no
    // errors, so it must not replace the ones on screen.
    it("marks a tick as a background read that keeps the errors on screen", () => {
        const { wrapper } = mountPoller("live", 5000);

        vi.advanceTimersByTime(5000);

        expect(hoisted.reload.mock.calls[0]![0]).toMatchObject({ headers: { "X-Oriel-Background": "1" }, preserveErrors: true });

        wrapper.unmount();
    });

    it("reloads only its own region's prop, on the declared cadence", () => {
        const { wrapper } = mountPoller("live", 5000);

        expect(activeOrielPolls()).toEqual({ "regions.live": 5000 });

        vi.advanceTimersByTime(5000);

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect((hoisted.reload.mock.calls[0]![0] as { only: string[] }).only).toEqual(["regions.live"]);

        settle();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("runs ONE timer per region, at the shortest interval declared in it", () => {
        // A reload refreshes the whole region whatever asked, so a second timer would fetch the
        // same payload twice.
        const slow = mountPoller("live", 20_000);
        const fast = mountPoller("live", 5000);

        expect(activeOrielPolls()).toEqual({ "regions.live": 5000 });

        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();

        // The faster subscriber leaving hands the region back to the slower one
        // rather than leaving it running fast forever.
        fast.wrapper.unmount();
        expect(activeOrielPolls()).toEqual({ "regions.live": 20_000 });

        slow.wrapper.unmount();
        expect(activeOrielPolls()).toEqual({});
    });

    it("keeps two regions on their own timers", () => {
        const a = mountPoller("live", 5000);
        const b = mountPoller("totals", 10_000);

        expect(activeOrielPolls()).toEqual({ "regions.live": 5000, "regions.totals": 10_000 });

        vi.advanceTimersByTime(10_000);

        const targets = hoisted.reload.mock.calls.map(([options]) => (options as { only: string[] }).only[0]);
        expect(targets).toContain("regions.live");
        expect(targets).toContain("regions.totals");

        settle();
        a.wrapper.unmount();
        b.wrapper.unmount();
    });

    it("fires nothing while a reload it started is still outstanding", () => {
        const { wrapper } = mountPoller("live", 5000);

        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        // Three more ticks pass with the first response still in flight.
        vi.advanceTimersByTime(15_000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("STOPS on a hidden tab, where Livewire only throttles, and resumes on return", () => {
        const { wrapper } = mountPoller("live", 5000);

        const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));

        vi.advanceTimersByTime(60_000);
        expect(hoisted.reload).not.toHaveBeenCalled();

        // The positive control: the same timer, the same interval, and the only
        // thing that changed is the tab coming back.
        visibility.mockReturnValue("visible");
        document.dispatchEvent(new Event("visibilitychange"));

        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        visibility.mockRestore();
        wrapper.unmount();
    });

    it("makes NO further request once its region unmounts", () => {
        // A naive implementation leaks the interval past the component that owns it, and every DOM
        // assertion stays green while it does.
        const { wrapper } = mountPoller("live", 5000);

        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        settle();

        wrapper.unmount();

        expect(activeOrielPolls()).toEqual({});

        vi.advanceTimersByTime(60_000);
        expect(hoisted.reload).not.toHaveBeenCalled();
    });

    it("backs off on an error and resets on the first success", () => {
        const { wrapper } = mountPoller("live", 5000);

        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        settle("error");

        // Doubled: the next tick is skipped and the one after it fires.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        settle("error");

        // Doubled again: a backoff of four fires on the FOURTH tick, so three
        // ticks are one short of it and the fourth is where the request lands.
        vi.advanceTimersByTime(15_000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        settle("success");

        // Reset: back to every tick. The success ramp does NOT interfere here,
        // because it takes a run of four successes to move one step and an
        // error had just cleared its counter.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("backs off on a dropped connection too, and keeps Inertia's error dialog off every failed tick", () => {
        const { wrapper } = mountPoller("live", 5000);

        vi.advanceTimersByTime(5000);
        expect(settle("offline")).toEqual([false]);

        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(settle("error")).toEqual([false]);

        settle();
        wrapper.unmount();
    });

    /**
     * The success ramp. The request cadence is the property under test in every assertion below:
     * the server answers identically whether the client ramped or not, so a DOM assertion would
     * pass on a ramp that never ramped.
     */
    function keepAnswering(times: number, interval = 5000): void {
        for (let i = 0; i < times; i += 1) {
            // Advance far enough to clear any stride currently in force.
            vi.advanceTimersByTime(interval * 8);
            settle("success");
        }
    }

    it("holds the declared cadence for a run of successes before it relaxes at all", () => {
        const { wrapper } = mountPoller("live", 5000);

        // Four consecutive ticks at the declared rate, each asserted: stepping on every success
        // would double the interval the first time the server answered.
        for (let tick = 0; tick < 4; tick += 1) {
            vi.advanceTimersByTime(5000);
            expect(hoisted.reload).toHaveBeenCalledTimes(1);
            settle("success");
        }

        // The fourth success took the first step, so now a tick is skipped.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("ramps to a ceiling and keeps polling there rather than walking to silence", () => {
        const { wrapper } = mountPoller("live", 5000);

        // Drive far past the cap: sixteen successes would be four steps if the
        // ramp were unbounded, and RAMP_CAP is four.
        keepAnswering(40);

        // At the ceiling the stride is four intervals: three skipped, then one
        // fires. Asserted as a pair so "it stopped polling" cannot pass.
        vi.advanceTimersByTime(15_000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        settle("success");

        // And it is a CEILING rather than a pause: the same pattern repeats
        // instead of growing, which is what an uncapped ramp would not do.
        vi.advanceTimersByTime(15_000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("hands the declared interval back when the server errors", () => {
        const { wrapper } = mountPoller("live", 5000);

        keepAnswering(40);

        // Positive control that the ramp is live before its reset is asserted:
        // without this, the pair below would pass on a ramp that never ramped.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(15_000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        // An error drops the ramp to 1 and doubles the backoff to 2, so the
        // stride FALLS from four to two rather than compounding to eight. That
        // is what holding the two multipliers apart and taking the larger buys.
        settle("error");
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("drops the ramp when the reader comes back to the tab", () => {
        const { wrapper } = mountPoller("live", 5000);

        keepAnswering(40);

        // Ramped: the next tick is skipped. Positive control for the reset.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).not.toHaveBeenCalled();

        document.dispatchEvent(new Event("visibilitychange"));

        // Back at the declared interval, because a reader returning to a tab is
        // the one moment we know the data is being looked at.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("follows an interval that changes without leaving the old timer running", async () => {
        const { wrapper, value } = mountPoller("live", 20_000);

        expect(activeOrielPolls()).toEqual({ "regions.live": 20_000 });

        value.value = 5000;
        await wrapper.vm.$nextTick();

        expect(activeOrielPolls()).toEqual({ "regions.live": 5000 });

        // The old 20s timer is genuinely gone, not merely joined: one tick at
        // the new cadence produces exactly one request.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("stops a RUNNING poll when its interval resolves to nothing", async () => {
        // The terminal stop: a poll that was genuinely running and then loses its interval, which
        // a server-side condition answering `null` produces. The cases above cover
        // interval-to-interval and mounted-already-undefined, not this transition.
        const { wrapper, value } = mountPoller("live", 5000);

        // The positive control, and it is what makes the silence below mean
        // anything: this timer was live and it really did fire.
        expect(activeOrielPolls()).toEqual({ "regions.live": 5000 });
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        settle();

        // The server says "nothing left to poll for" by OMITTING the prop
        // (`pollingInterval(fn () => null)` serializes the key absent), and the
        // poll's own reload is an ordinary Inertia visit, so Inertia replaces
        // the page props and Vue carries the disappearance into the watcher.
        value.value = undefined;
        await wrapper.vm.$nextTick();

        expect(activeOrielPolls()).toEqual({});

        vi.advanceTimersByTime(60_000);
        expect(hoisted.reload).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    it("warns and installs nothing for a widget outside every region", () => {
        // Unreachable through the builders, which refuse it at serialization, but reachable
        // through a hand-wired envelope, where silence would be an inert control.
        const { wrapper } = mountPoller(undefined, 5000);

        expect(spies.warn).toHaveBeenCalledTimes(1);
        expect(spies.warn.mock.calls[0]![0]).toContain("not inside a region");
        spies.warn.mockClear();

        vi.advanceTimersByTime(60_000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        expect(activeOrielPolls()).toEqual({});

        wrapper.unmount();
    });

    // preserveUrl keeps the address bar, but a tick sent before a state visit in its own region
    // still carries the older state, and unsuperseded it would land after the visit and put the
    // older rows back. The request is the property.
    it("cancels its region's tick in flight when a state visit in that region supersedes it", () => {
        const { wrapper } = mountPoller("feed", 5000);
        const cancel = vi.fn();

        vi.advanceTimersByTime(5000);
        (hoisted.reload.mock.calls[0]![0] as { onCancelToken: (token: { cancel: () => void }) => void }).onCancelToken({ cancel });

        const release = supersedeOrielPolls(["regions.feed"]);

        expect(cancel).toHaveBeenCalledTimes(1);

        release();
        wrapper.unmount();
    });

    it("holds its region's ticks until the superseding visit finishes, then resumes", () => {
        const { wrapper } = mountPoller("feed", 5000);

        const release = supersedeOrielPolls(["regions.feed"]);

        // A tick fired DURING the visit would read the older URL too, so it waits.
        vi.advanceTimersByTime(15_000);
        expect(hoisted.reload).not.toHaveBeenCalled();

        release();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("leaves another region's poll alone, and does nothing for a visit with no scope", () => {
        const { wrapper } = mountPoller("feed", 5000);
        const cancel = vi.fn();

        vi.advanceTimersByTime(5000);
        (hoisted.reload.mock.calls[0]![0] as { onCancelToken: (token: { cancel: () => void }) => void }).onCancelToken({ cancel });

        supersedeOrielPolls(["regions.other"])();
        supersedeOrielPolls(undefined)();

        expect(cancel).not.toHaveBeenCalled();

        // The positive control: the same region's own tick is still the next one out.
        settle();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });
});

// Open item 19: region names repeat across pages and the poll map is keyed by name. It holds because
// Vue stops the outgoing page's scope (and so the poll's onScopeDispose) during the keyed patch,
// before the incoming page's setup; only the onUnmounted hooks run after it, the order 3efdfcc met.
describe("a polled region on the next page", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        hoisted.reload.mockClear();
    });

    afterEach(() => {
        while (mounted.length > 0) {
            mounted.pop()?.unmount();
        }

        vi.useRealTimers();
    });

    it("starts at the declared cadence when the page it replaced backed off a region of the same name", async () => {
        const controllers: Array<{ backoff: number }> = [];
        const Page = defineComponent({
            setup() {
                // Each page provides its own regions, as OrielPage does.
                provide(orielRegionsKey, computed(() => ({})));
                controllers.push(useOrielPoll("live", ref(5000)));

                return () => h("div");
            },
        });
        const visit = ref(1);
        const wrapper = mount(defineComponent({ setup: () => () => h(Page, { key: visit.value }) }));
        mounted.push(wrapper);

        vi.advanceTimersByTime(5000);
        settle("error");
        expect(controllers[0]!.backoff).toBe(2);

        visit.value = 2;
        await nextTick();

        expect(controllers[1]!.backoff).toBe(1);
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        settle();
    });
});
