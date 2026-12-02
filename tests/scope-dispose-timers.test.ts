import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), request: vi.fn((_url: string): Promise<unknown> => Promise.resolve([])) }));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: hoisted.get },
    http: {
        getClient: () => ({
            request: ({ url }: { url: string }) => hoisted.request(url).then((data) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
        }),
    },
    usePage: () => ({ props: {} }),
}));

const sonner = vi.hoisted(() => ({ toast: { error: vi.fn() } }));
vi.mock("vue-sonner", () => sonner);

import { useAsyncOptions } from "@/composables/orielAsyncOptions";
import { useGlobalSearch } from "@/composables/orielGlobalSearch";
import { useOrielTableState } from "@/composables/orielTableState";

/**
 * A composable that schedules a timer or a request cancels it when its scope is disposed, so a
 * search typed on one page is not sent after the reader has left it (renderer R4-05, X-03). Each
 * case has its positive control: the same debounce fires while the component stays mounted.
 */
function host<T>(setup: () => T) {
    let state: T | undefined;
    const wrapper = mount(defineComponent({ setup: () => ((state = setup()), () => h("div")) }));

    return { wrapper, state: state! };
}

beforeEach(() => {
    vi.useFakeTimers();
    hoisted.get.mockReset();
    hoisted.request.mockClear();
    window.history.replaceState({}, "", "/members");
});

afterEach(() => {
    vi.useRealTimers();
});

describe("a debounced table search", () => {
    it("sends the term while its table is mounted", () => {
        const { wrapper, state } = host(() => useOrielTableState({ search: { enabled: true } }));

        state.setSearch("ada");
        state.setColumnSearch("name", "ada");
        vi.advanceTimersByTime(2000);

        expect(hoisted.get).toHaveBeenCalledTimes(2);
        wrapper.unmount();
    });

    it("sends nothing once its table has gone with its page, nor for a column search", () => {
        const { wrapper, state } = host(() => useOrielTableState({ search: { enabled: true } }));

        state.setSearch("ada");
        state.setColumnSearch("name", "ada");
        wrapper.unmount();
        window.history.replaceState({}, "", "/teams");
        vi.advanceTimersByTime(2000);

        expect(hoisted.get).not.toHaveBeenCalled();
    });
});

describe("a select's async options", () => {
    function select() {
        const query = ref("");

        return { query, ...host(() => useAsyncOptions({ url: () => "/members/_oriel/options/role", query, debounceMs: () => 300 })) };
    }

    it("searches while the field is mounted", async () => {
        const { query, wrapper } = select();

        query.value = "ad";
        await nextTick();
        vi.advanceTimersByTime(300);

        expect(hoisted.request).toHaveBeenCalledTimes(1);
        wrapper.unmount();
    });

    it("sends no search once the field has unmounted inside its debounce", async () => {
        const { query, wrapper } = select();

        query.value = "ad";
        await nextTick();
        wrapper.unmount();
        vi.advanceTimersByTime(300);

        expect(hoisted.request).not.toHaveBeenCalled();
    });
});

describe("an options search in flight", () => {
    it("toasts no failure for a field that has unmounted, and does while it is mounted", async () => {
        let fail: (() => void) | undefined;
        hoisted.request.mockImplementation(() => new Promise((_, reject) => (fail = () => reject({ response: { status: 419, data: "", headers: {} } }))));
        sonner.toast.error.mockClear();
        const query = ref("");
        const field = () => host(() => useAsyncOptions({ url: () => "/members/_oriel/options/role", query, debounceMs: () => 0 }));

        const kept = field();
        query.value = "ad";
        await nextTick();
        vi.advanceTimersByTime(0);
        fail!();
        await vi.runAllTimersAsync();
        expect(sonner.toast.error).toHaveBeenCalledTimes(1);
        kept.wrapper.unmount();

        sonner.toast.error.mockClear();
        query.value = "";
        await nextTick();
        const left = field();
        query.value = "ada";
        await nextTick();
        vi.advanceTimersByTime(0);
        left.wrapper.unmount();
        fail!();
        await vi.runAllTimersAsync();

        expect(sonner.toast.error).not.toHaveBeenCalled();
        hoisted.request.mockImplementation(() => Promise.resolve([]));
    });
});

describe("the global search", () => {
    function search() {
        const query = ref("");

        return { query, ...host(() => useGlobalSearch({ url: () => "/_oriel/search", query, debounceMs: () => 300 } as Parameters<typeof useGlobalSearch>[0])) };
    }

    it("searches while it is mounted", async () => {
        const { query, wrapper } = search();

        query.value = "ad";
        await nextTick();
        vi.advanceTimersByTime(300);

        expect(hoisted.request).toHaveBeenCalledTimes(1);
        wrapper.unmount();
    });

    it("sends no search once it has unmounted inside its debounce", async () => {
        const { query, wrapper } = search();

        query.value = "ad";
        await nextTick();
        wrapper.unmount();
        vi.advanceTimersByTime(300);

        expect(hoisted.request).not.toHaveBeenCalled();
    });
});
