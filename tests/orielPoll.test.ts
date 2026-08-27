import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { mount } from "@vue/test-utils";
import { installConsoleGuard } from "./console-guard";

const hoisted = vi.hoisted(() => ({
    reload: vi.fn<(options: Record<string, unknown>) => void>(),
}));

vi.mock("@inertiajs/vue3", () => ({ router: { reload: hoisted.reload } }));

const { activeOrielPolls, useOrielPoll } = await import("@/composables/orielPoll");

const spies = installConsoleGuard();

/**
 * ADR-0059 D2. The poll is a REQUEST ON A TIMER, so rule 9 makes the request
 * itself the property under test rather than any resulting DOM: the server
 * produces an identical page whether the client polled or not.
 *
 * Its stop conditions are the named mutation-check seam, and they are the half
 * that cannot be inherited: `router.reload` is `async: true`, which Inertia
 * routes to a stream configured `{ maxConcurrent: Infinity, interruptible:
 * false }`, so nothing upstream de-duplicates or cancels a stacked poll.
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

/** Resolves a reload as Inertia would, running the callbacks it was handed. */
function settle(outcome: "success" | "error" = "success"): void {
    for (const [options] of hoisted.reload.mock.calls) {
        const handlers = options as { onSuccess?: () => void; onError?: () => void; onFinish?: () => void };

        outcome === "success" ? handlers.onSuccess?.() : handlers.onError?.();
        handlers.onFinish?.();
    }

    hoisted.reload.mockClear();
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

    it("reloads only its own region's prop, on the declared cadence", () => {
        const { wrapper } = mountPoller("live", 5000);

        expect(activeOrielPolls()).toEqual({ live: 5000 });

        vi.advanceTimersByTime(5000);

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect((hoisted.reload.mock.calls[0]![0] as { only: string[] }).only).toEqual(["regions.live"]);

        settle();
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("runs ONE timer per region, at the shortest interval declared in it", () => {
        // The sub-question D2's verdict left open, defaulted and pinned: a
        // reload refreshes the whole region whatever asked for it, so a second
        // timer would fetch the same payload twice.
        const slow = mountPoller("live", 20_000);
        const fast = mountPoller("live", 5000);

        expect(activeOrielPolls()).toEqual({ live: 5000 });

        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();

        // The faster subscriber leaving hands the region back to the slower one
        // rather than leaving it running fast forever.
        fast.wrapper.unmount();
        expect(activeOrielPolls()).toEqual({ live: 20_000 });

        slow.wrapper.unmount();
        expect(activeOrielPolls()).toEqual({});
    });

    it("keeps two regions on their own timers", () => {
        const a = mountPoller("live", 5000);
        const b = mountPoller("totals", 10_000);

        expect(activeOrielPolls()).toEqual({ live: 5000, totals: 10_000 });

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
        // THE mutation-check assertion. A naive implementation leaks the
        // interval past the component that owns it, and every DOM assertion in
        // the suite stays green while it does.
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

        // Reset: back to every tick.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("follows an interval that changes without leaving the old timer running", async () => {
        const { wrapper, value } = mountPoller("live", 20_000);

        expect(activeOrielPolls()).toEqual({ live: 20_000 });

        value.value = 5000;
        await wrapper.vm.$nextTick();

        expect(activeOrielPolls()).toEqual({ live: 5000 });

        // The old 20s timer is genuinely gone, not merely joined: one tick at
        // the new cadence produces exactly one request.
        vi.advanceTimersByTime(5000);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        settle();
        wrapper.unmount();
    });

    it("stops a RUNNING poll when its interval resolves to nothing", async () => {
        // The terminal stop (ADR-0071 D3, re-sized to XS by the seventh
        // election because the capability already ships). The suite covered
        // interval-to-interval above and mounted-already-undefined at the top,
        // and neither is this transition: a poll that was genuinely running and
        // then loses its interval, which is what a server-side condition
        // answering `null` produces.
        const { wrapper, value } = mountPoller("live", 5000);

        // The positive control, and it is what makes the silence below mean
        // anything: this timer was live and it really did fire.
        expect(activeOrielPolls()).toEqual({ live: 5000 });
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
        // Unreachable through the builders, which refuse it at serialization,
        // and reachable through a hand-wired envelope: silence there would be
        // the inert control this project declines to ship.
        const { wrapper } = mountPoller(undefined, 5000);

        expect(spies.warn).toHaveBeenCalledTimes(1);
        expect(spies.warn.mock.calls[0]![0]).toContain("not inside a region");
        spies.warn.mockClear();

        vi.advanceTimersByTime(60_000);
        expect(hoisted.reload).not.toHaveBeenCalled();
        expect(activeOrielPolls()).toEqual({});

        wrapper.unmount();
    });
});
