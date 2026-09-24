import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), reload: vi.fn() }));

// BOTH verbs, deliberately. The table's own state visit goes through
// `router.get` and the poll through `router.reload`, and the whole point of the
// assertions below is that the two agree about what they address — which a mock
// carrying only one of them could not show.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, reload: hoisted.reload } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { orielRegionNameKey } from "@/composables/orielPage";
import { useOrielPoll } from "@/composables/orielPoll";
import { useOrielTableState } from "@/composables/orielTableState";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * ADR-0094, the renderer half of the table poll. Rule 9 applies exactly as it
 * does one node over: the property under test is the REQUEST, never anything
 * rendered, because the server answers identically whether the client polled.
 *
 * What is new here and is not inherited from the widget cases: a Stat and a
 * Chart have no state visits of their own, so a table is the first node where a
 * poll and a navigation can be in flight at once.
 */
function mountPolledTable(options: { region?: string; interval?: number } = {}) {
    const interval = ref(options.interval);
    let state!: ReturnType<typeof useOrielTableState>;

    const Host = defineComponent({
        setup() {
            state = useOrielTableState({});
            useOrielPoll(state.regionName, interval);

            return () => h("div");
        },
    });

    const wrapper = mount(
        Host,
        options.region === undefined
            ? {}
            : { global: { provide: { [orielRegionNameKey as symbol]: options.region } } },
    );

    return { wrapper, state, interval };
}

beforeEach(() => {
    vi.useFakeTimers();
    hoisted.get.mockReset();
    hoisted.reload.mockReset();
    window.history.replaceState({}, "", "/members");
});

afterEach(() => {
    vi.useRealTimers();
});

describe("a table's poll", () => {
    it("reloads only the region the table's own state visit scopes to", () => {
        const { wrapper } = mountPolledTable({ region: "members", interval: 5000 });

        vi.advanceTimersByTime(5000);

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect((hoisted.reload.mock.calls[0]![0] as { only?: string[] }).only).toEqual(["regions.members"]);

        wrapper.unmount();
    });

    it("stays silent with no interval, which is every table shipped before this", () => {
        const { wrapper } = mountPolledTable({ region: "members" });

        vi.advanceTimersByTime(60_000);

        expect(hoisted.reload).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    // THE ONE THAT COULD NOT BE INHERITED. `router.reload` is async and
    // non-interruptible; `router.get` is neither, so nothing upstream makes one
    // cancel the other. This test used to rest on both addressing the SAME prop,
    // reasoning that the later response replaces the earlier wholesale. That was
    // the defect rather than the guard: a tick carrying the older URL that lands
    // later replaces the fresh rows with stale ones (ADR-0100's filed sibling,
    // confirmed by execution). So the sort now holds the tick until it finishes,
    // and the tick that follows still addresses the sort's own scope.
    it("holds its tick while a sort in the same region is in flight, then addresses the sort's scope", () => {
        const { wrapper, state } = mountPolledTable({ region: "members", interval: 5000 });

        state.setSort("name", "asc");
        vi.advanceTimersByTime(5000);

        expect(hoisted.reload).not.toHaveBeenCalled();

        const sort = hoisted.get.mock.calls.at(-1)![2] as { only?: string[]; onFinish: () => void };

        sort.onFinish();
        vi.advanceTimersByTime(5000);

        const pollScope = (hoisted.reload.mock.calls.at(-1)![0] as { only?: string[] }).only;

        expect(sort.only).toEqual(["regions.members"]);
        expect(pollScope).toEqual(sort.only);

        wrapper.unmount();
    });

    // The client refuses a region-less poll rather than falling back to an
    // unscoped reload, which MATCHES the server guard rather than duplicating
    // it: the builders make this unreachable, so the only way here is a
    // hand-written envelope, and silence would be the inert control again.
    it("ignores an interval outside any region, and says so", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { wrapper } = mountPolledTable({ interval: 5000 });

        vi.advanceTimersByTime(60_000);

        expect(hoisted.reload).not.toHaveBeenCalled();
        expect(warn.mock.calls.flat().join(" ")).toContain("not inside a region");

        warn.mockRestore();
        wrapper.unmount();
    });
});

/**
 * The same assertions one level up, through the real component, because the
 * cases above mount the two composables by hand and would pass on a component
 * that never wired them together. This is the pair that fails if OrielTable
 * stops handing the poll the region its own state visit resolved.
 */
describe("the table component's poll wiring", () => {
    function polledTableNode(props: Record<string, unknown> = {}): OrielNode {
        return {
            type: "table",
            props: {
                id: "members",
                columns: [{ key: "name", label: "Name" }],
                rows: [{ _key: "1", name: "Ada Lovelace" }],
                pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
                ...props,
            },
        };
    }

    it("polls the enclosing region when the wire carries an interval", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: polledTableNode({ pollingInterval: 5000 }) },
            global: { provide: { [orielRegionNameKey as symbol]: "members" } },
        });

        vi.advanceTimersByTime(5000);

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect((hoisted.reload.mock.calls[0]![0] as { only?: string[] }).only).toEqual(["regions.members"]);

        wrapper.unmount();
    });

    it("stays silent on a table that declared none", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: polledTableNode() },
            global: { provide: { [orielRegionNameKey as symbol]: "members" } },
        });

        vi.advanceTimersByTime(60_000);

        expect(hoisted.reload).not.toHaveBeenCalled();

        wrapper.unmount();
    });
});
