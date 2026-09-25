import { mount } from "@vue/test-utils";
import { nextTick, reactive } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The ADR-0031 select breadth: the combobox modes (searchable single, chips
// multiple), the async options contract (debounce, query encoding, pairs
// mapping, malformed tolerance), and the edit-value guarantee (a prefilled
// label renders with zero fetches, observed through the useHttp spy).
const hoisted = vi.hoisted(() => ({
    httpGet: vi.fn((_url: string): Promise<unknown> => Promise.resolve([])),
    toastError: vi.fn(),
}));

// Part B raises a toast for an expired session or a throttle; the toaster's own
// rendering has its own real-component suite, so only the imperative call is spied.
vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError } }));

// Part B moved the options fetch onto Inertia's own HTTP client, the one every
// visit uses, so the spy sits behind that client rather than behind useHttp. The
// httpGet(url) => data shape is kept so every assertion below still reads as
// "which url was fetched, and what came back".
vi.mock("@inertiajs/vue3", () => ({
    http: {
        getClient: () => ({
            request: ({ url }: { url: string }) =>
                hoisted.httpGet(url).then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
        }),
    },
    usePage: () => ({ props: {} }),
}));

import type { OrielFormContext } from "@/index";
import { orielFormKey } from "@/index";
import OrielSelect from "@/components/OrielSelect.vue";
import { tolerantPairs } from "@/composables/orielAsyncOptions";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const chrome = {
    search_prompt: "Start typing to search…",
    loading: "Loading…",
    no_results: "No results found",
    no_options: "No options",
    remove: "Remove :label",
};

const options = [
    { value: "us", label: "United States" },
    { value: "gb", label: "United Kingdom" },
];

function makeContext(seed: Record<string, unknown> = {}) {
    const values: Record<string, unknown> = { ...seed };
    const validated: string[] = [];

    const context: OrielFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        errorFor: () => undefined,
        errorsFor: () => [],
        errorKeysFor: () => [],
        validate: (name) => {
            validated.push(name);
        },
        clearErrors: () => {},
        validateOnly: () => {},
    };

    return { context, values, validated };
}

function withForm(context: OrielFormContext) {
    // attachTo: the combobox's open-on-click listener binds to a real DOM node,
    // so the component must live in the document (the same reason the browser
    // suite sees focus-open work).
    return { attachTo: document.body, global: { provide: { [orielFormKey]: context } } };
}

beforeEach(() => {
    hoisted.httpGet.mockClear();
    hoisted.httpGet.mockImplementation(() => Promise.resolve([]));
    hoisted.toastError.mockClear();
});

afterEach(() => {
    vi.useRealTimers();
    // Attached mounts accumulate in the body, so each test starts from an empty
    // document. This used to be load bearing for a reason that was a DEFECT
    // rather than hygiene: the open-on-click listener was resolved through
    // document.getElementById, so a leftover mount's duplicate id swallowed the
    // next mount's listener. The listener now binds through a template ref, and
    // the two-mount pin at the foot of this file holds that fixed.
    document.body.innerHTML = "";
});

async function openCombobox(wrapper: ReturnType<typeof mount>): Promise<void> {
    await wrapper.find("input").trigger("click");
    await nextTick();
}

describe("the searchable single combobox", () => {
    it("renders the combobox instead of the listbox and filters static options client-side", async () => {
        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "country", label: "Country", options, searchable: true, translations: chrome },
            ...withForm(context),
        });

        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(false);

        await openCombobox(wrapper);
        expect(wrapper.findAll("[data-oriel-select-option]")).toHaveLength(2);

        await wrapper.find("input").setValue("king");
        await nextTick();

        const shown = wrapper.findAll("[data-oriel-select-option]");
        expect(shown).toHaveLength(1);
        expect(shown[0]!.text()).toBe("United Kingdom");
        expect(hoisted.httpGet).not.toHaveBeenCalled();
    });

    it("shows the localized no-results copy when the filter excludes everything", async () => {
        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "country", options, searchable: true, translations: chrome },
            ...withForm(context),
        });

        await openCombobox(wrapper);
        await wrapper.find("input").setValue("zzz");
        await nextTick();

        expect(wrapper.find("[data-oriel-select-no-results]").text()).toBe("No results found");
    });

    it("binds a picked option into form state", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "country", options, searchable: true, translations: chrome },
            ...withForm(context),
        });

        await openCombobox(wrapper);
        await wrapper.find('[data-oriel-select-option="gb"]').trigger("click");

        expect(values.country).toBe("gb");
    });
});

describe("the edit-value guarantee (ADR-0031 D5)", () => {
    it("renders the selectedOptions label for a prefilled value with zero fetches", async () => {
        const { context } = makeContext({ owner: 7 });
        const wrapper = mount(OrielSelect, {
            props: {
                name: "owner",
                label: "Owner",
                options,
                default: 7,
                searchable: true,
                optionsUrl: "/opts",
                selectedOptions: [{ value: 7, label: "Amara Okafor" }],
                translations: chrome,
            },
            ...withForm(context),
        });

        await nextTick();

        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("Amara Okafor");
        expect(hoisted.httpGet).not.toHaveBeenCalled();
    });

    // reka writes the label into the input at mount, so without a gate the debounce
    // searched for it a second later.
    it("never searches for the label it was prefilled with, and still searches what is typed", async () => {
        vi.useFakeTimers();
        const { context } = makeContext({ owner: 7 });
        const wrapper = mount(OrielSelect, {
            props: {
                name: "owner",
                options,
                default: 7,
                searchable: true,
                optionsUrl: "/opts",
                selectedOptions: [{ value: 7, label: "Amara Okafor" }],
                translations: chrome,
            },
            ...withForm(context),
        });

        await nextTick();
        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("Amara Okafor");

        await vi.advanceTimersByTimeAsync(5000);
        expect(hoisted.httpGet).not.toHaveBeenCalled();

        await openCombobox(wrapper);
        await wrapper.find("input").setValue("okaf");
        await vi.advanceTimersByTimeAsync(1000);

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.httpGet).toHaveBeenCalledWith("/opts?search=okaf");
    });

    it("never searches for the label a pick writes back", async () => {
        vi.useFakeTimers();
        const values = reactive<Record<string, unknown>>({});
        const { context } = makeContext();
        context.value = (name) => values[name];
        context.setValue = (name, value) => {
            values[name] = value;
        };
        const wrapper = mount(OrielSelect, {
            props: { name: "country", options, optionsUrl: "/opts", translations: chrome },
            ...withForm(context),
        });

        await openCombobox(wrapper);
        await wrapper.find('[data-oriel-select-option="gb"]').trigger("click");
        await vi.advanceTimersByTimeAsync(5000);

        expect(values.country).toBe("gb");
        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("United Kingdom");
        expect(hoisted.httpGet).not.toHaveBeenCalled();
    });

    it("falls back to the raw value when no pair resolves it", async () => {
        const { context } = makeContext({ owner: 9 });
        const wrapper = mount(OrielSelect, {
            props: { name: "owner", options: [], default: 9, searchable: true, translations: chrome },
            ...withForm(context),
        });

        await nextTick();

        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("9");
    });
});

describe("the multiple chips combobox (ADR-0031 D4)", () => {
    it("renders a chip per selected value with the interpolated remove aria, and removes on click", async () => {
        const { context, values } = makeContext({ countries: ["us", "gb"] });
        const wrapper = mount(OrielSelect, {
            props: { name: "countries", options, multiple: true, default: ["us", "gb"], translations: chrome },
            ...withForm(context),
        });

        const chips = wrapper.findAll("[data-oriel-select-chip]");
        expect(chips).toHaveLength(2);
        expect(chips[0]!.text()).toContain("United States");

        const remove = chips[0]!.find("button");
        expect(remove.attributes("aria-label")).toBe("Remove United States");

        await remove.trigger("click");
        expect(values.countries).toEqual(["gb"]);
    });

    it("hides chosen options from the open list and adds a picked option to the array", async () => {
        const { context, values } = makeContext({ countries: ["us"] });
        const wrapper = mount(OrielSelect, {
            props: { name: "countries", options, multiple: true, translations: chrome },
            ...withForm(context),
        });

        await openCombobox(wrapper);

        const shown = wrapper.findAll("[data-oriel-select-option]");
        expect(shown).toHaveLength(1);
        expect(shown[0]!.text()).toBe("United Kingdom");

        await shown[0]!.trigger("click");
        expect(values.countries).toEqual(["us", "gb"]);
    });

    it("removes the last chip on Backspace with an empty query", async () => {
        const { context, values } = makeContext({ countries: ["us", "gb"] });
        const wrapper = mount(OrielSelect, {
            props: { name: "countries", options, multiple: true, translations: chrome },
            ...withForm(context),
        });

        await wrapper.find("input").trigger("keydown", { key: "Backspace" });
        expect(values.countries).toEqual(["us"]);

        await wrapper.find("input").setValue("uni");
        await wrapper.find("input").trigger("keydown", { key: "Backspace" });
        expect(values.countries).toEqual(["us"]);
    });

    it("revalidates a live multiple select on every commit", async () => {
        const { context, validated } = makeContext({ countries: ["us"] });
        const wrapper = mount(OrielSelect, {
            props: { name: "countries", options, multiple: true, live: true, translations: chrome },
            ...withForm(context),
        });

        await wrapper.find("[data-oriel-select-chip] button").trigger("click");
        expect(validated).toEqual(["countries"]);
    });
});

describe("the async options contract (ADR-0031 D1/D3)", () => {
    it("debounces, encodes the query, maps the pairs, and never fetches below one character", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: 2, label: "Design" }]));

        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "team", optionsUrl: "/teams/options", searchDebounce: 300, translations: chrome },
            ...withForm(context),
        });

        await wrapper.find("input").trigger("click");
        await nextTick();

        // Async with no static options and an empty query: the search prompt.
        expect(wrapper.find("[data-oriel-select-search-prompt]").text()).toBe("Start typing to search…");
        expect(hoisted.httpGet).not.toHaveBeenCalled();

        await wrapper.find("input").setValue("de s");
        await nextTick();

        // Inside the debounce window: loading, but no request yet.
        expect(hoisted.httpGet).not.toHaveBeenCalled();
        expect(wrapper.find("[data-oriel-select-loading]").text()).toBe("Loading…");

        vi.advanceTimersByTime(300);
        await vi.runAllTimersAsync();
        await nextTick();

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.httpGet).toHaveBeenCalledWith("/teams/options?search=de%20s");

        const shown = wrapper.findAll("[data-oriel-select-option]");
        expect(shown).toHaveLength(1);
        expect(shown[0]!.text()).toBe("Design");
    });

    it("restores the static options when the query clears", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: "x", label: "Endpoint hit" }]));

        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "team", options, optionsUrl: "/teams/options", translations: chrome },
            ...withForm(context),
        });

        await wrapper.find("input").trigger("click");
        await wrapper.find("input").setValue("des");
        vi.advanceTimersByTime(1000);
        await vi.runAllTimersAsync();
        await nextTick();

        expect(wrapper.findAll("[data-oriel-select-option]")).toHaveLength(1);

        await wrapper.find("input").setValue("");
        await nextTick();

        expect(wrapper.findAll("[data-oriel-select-option]")).toHaveLength(2);
        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
    });

    it("shows the no-results copy when the endpoint returns an empty set", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(() => Promise.resolve([]));

        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "team", optionsUrl: "/teams/options", translations: chrome },
            ...withForm(context),
        });

        await wrapper.find("input").trigger("click");
        await wrapper.find("input").setValue("zzz");
        vi.advanceTimersByTime(1000);
        await vi.runAllTimersAsync();
        await nextTick();

        expect(wrapper.find("[data-oriel-select-no-results]").text()).toBe("No results found");
    });
});

describe("malformed response tolerance (ADR-0031 D3)", () => {
    it("drops malformed entries and keeps the valid remainder", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        expect(
            tolerantPairs([
                { value: 1, label: "Ada" },
                { value: { nested: true }, label: "Bad value" },
                { label: "No value" },
                "not an object",
                null,
                { value: 2, label: 7 },
            ]),
        ).toEqual([
            { value: 1, label: "Ada" },
            { value: 2, label: "7" },
        ]);

        warn.mockRestore();
    });

    it("treats a non-array body as empty rather than throwing", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        expect(tolerantPairs({ data: [] })).toEqual([]);
        expect(tolerantPairs("nope")).toEqual([]);
        expect(tolerantPairs(undefined)).toEqual([]);

        warn.mockRestore();
    });
});

describe("tolerance and the plain mode", () => {
    it("keeps the plain listbox when no breadth prop is set", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "country", options },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(true);
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(false);
    });

    it("tolerates unknown props on the node", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "country", options, searchable: true, mysteryProp: "ignored" } as never,
            ...withForm(context),
        });

        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
    });
});

// ---- ADR-0035 Part B: the options fetch stops swallowing a failure ----

describe("async options failures (ADR-0035 Part B)", () => {
    /** Rejects the way Inertia's client rejects: an error carrying the response. */
    function httpFailure(status: number, headers: Record<string, string> = {}): () => Promise<never> {
        return () => Promise.reject({ response: { status, data: JSON.stringify({ message: "no" }), headers } });
    }

    async function search(term: string, wrapper: ReturnType<typeof mount>): Promise<void> {
        await wrapper.find("input").setValue(term);
        vi.advanceTimersByTime(1000);
        await vi.runAllTimersAsync();
        await nextTick();
    }

    function mountAsyncSelect() {
        const { context } = makeContext();

        return mount(OrielSelect, {
            props: { name: "team", options, optionsUrl: "/teams/options", translations: chrome },
            ...withForm(context),
        });
    }

    it("says the session expired without wedging the combobox", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(httpFailure(401));

        const wrapper = mountAsyncSelect();
        await wrapper.find("input").trigger("click");
        await search("des", wrapper);

        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("expired"));
        // Still usable: the loading state cleared and clearing the query brings
        // the static options back, which is the whole point of not wedging it.
        expect(wrapper.find("[data-oriel-select-loading]").exists()).toBe(false);

        await wrapper.find("input").setValue("");
        await nextTick();

        expect(wrapper.findAll("[data-oriel-select-option]")).toHaveLength(2);
        vi.useRealTimers();
    });

    it("backs off until Retry-After elapses on a 429, and never auto-retries", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(httpFailure(429, { "retry-after": "30" }));

        const wrapper = mountAsyncSelect();
        await wrapper.find("input").trigger("click");
        await search("des", wrapper);

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("Too many requests"));

        // This endpoint fires per keystroke, so hammering it through the
        // limiter's window would keep the window shut. Further searches are
        // suppressed rather than retried.
        await search("desi", wrapper);
        await search("desig", wrapper);

        expect(hoisted.httpGet, "no request while the cool-off holds").toHaveBeenCalledTimes(1);

        // Past Retry-After the endpoint is tried again, on the reader's next
        // keystroke rather than on a timer of ours.
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: 1, label: "Design" }]));
        vi.setSystemTime(Date.now() + 31_000);

        await search("design", wrapper);

        expect(hoisted.httpGet).toHaveBeenCalledTimes(2);
        vi.useRealTimers();
    });

    it("stays quiet on a 500, showing an empty remote list", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(httpFailure(500));

        const wrapper = mountAsyncSelect();
        await wrapper.find("input").trigger("click");
        await search("des", wrapper);

        expect(hoisted.toastError).not.toHaveBeenCalled();
        expect(wrapper.find("[data-oriel-select-no-results]").exists()).toBe(true);
        vi.useRealTimers();
    });
});

// ---- ADR-0061 D1: the lazy mode's request discipline ----
//
// Rule 9 territory. What is under test is something the CLIENT decides (when to
// ask the endpoint), and the rendered list looks identical whether the page was
// fetched once, twice, or on every open, so every assertion here counts
// REQUESTS. Each suppression ships beside the control that proves the same
// field can fetch at all, per the positive-control doctrine.
describe("lazyOptions (ADR-0061 D1)", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    function mountLazy(lazy: boolean) {
        const { context } = makeContext();

        return mount(OrielSelect, {
            props: { name: "team", optionsUrl: "/teams/options", lazyOptions: lazy, searchable: true, translations: chrome },
            ...withForm(context),
        });
    }

    async function type(term: string, wrapper: ReturnType<typeof mount>): Promise<void> {
        await wrapper.find("input").setValue(term);
        vi.advanceTimersByTime(1000);
        await vi.runAllTimersAsync();
        await nextTick();
    }

    it("fetches the unsearched first page once when the list opens", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: 1, label: "Platform" }]));

        const wrapper = mountLazy(true);

        // Nothing on mount: a field the user never opens costs nothing.
        expect(hoisted.httpGet).not.toHaveBeenCalled();

        await wrapper.find("input").trigger("click");
        await vi.runAllTimersAsync();
        await nextTick();

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.httpGet).toHaveBeenCalledWith("/teams/options?search=");
    });

    it("does not fetch again on a second open", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: 1, label: "Platform" }]));

        const wrapper = mountLazy(true);

        await wrapper.find("input").trigger("click");
        await vi.runAllTimersAsync();
        await wrapper.find("input").trigger("click");
        await vi.runAllTimersAsync();
        await nextTick();

        // v5 re-requests the identical list on every open with no cache of any
        // kind (select.js:1443-1494 at v5.7.6). This is the exceeding half.
        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
    });

    it("restores the first page from memory when the search clears, with no second request for it", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation((url: string) =>
            Promise.resolve(url.endsWith("search=") ? [{ value: 1, label: "Platform" }] : [{ value: 2, label: "Design" }]),
        );

        const wrapper = mountLazy(true);

        await wrapper.find("input").trigger("click");
        await vi.runAllTimersAsync();
        await type("des", wrapper);

        expect(hoisted.httpGet).toHaveBeenCalledTimes(2);

        await type("", wrapper);

        // Clearing is not a search: the primed page comes back from memory.
        expect(hoisted.httpGet).toHaveBeenCalledTimes(2);
        expect(wrapper.text()).toContain("Platform");
    });

    it("is the control: an async select that is NOT lazy still fetches nothing on open", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: 1, label: "Platform" }]));

        const wrapper = mountLazy(false);

        await wrapper.find("input").trigger("click");
        await vi.runAllTimersAsync();
        await nextTick();

        expect(hoisted.httpGet).not.toHaveBeenCalled();

        // ...and the same field does fetch once something is typed, so the
        // silence above is discipline rather than a broken endpoint.
        await type("des", wrapper);
        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
    });
});

// ---- The multi-app duplicate-id hazard (ADR-0071 amendment, red-first) ----
//
// Vue's `useId()` is unique per APP INSTANCE, not per document, so two Oriel
// apps mounted on one page both mint `v-0`. A listener resolved through
// `document.getElementById()` then binds to whichever mount rendered FIRST, and
// the second mount's own control is inert. Requests are counted rather than
// open state asserted, on the ADR-0061 D1 rule-9 reasoning: the list looks the
// same whether it was fetched or not.
describe("two mounts on one page (the duplicate-id hazard)", () => {
    function mountLazyAt(url: string) {
        const { context } = makeContext();

        return mount(OrielSelect, {
            props: { name: "team", optionsUrl: url, lazyOptions: true, searchable: true, translations: chrome },
            ...withForm(context),
        });
    }

    it("opens the SECOND mount's own list from the SECOND mount's own input", async () => {
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: 1, label: "Platform" }]));

        const first = mountLazyAt("/first/options");
        const second = mountLazyAt("/second/options");

        // The hazard, stated as data rather than assumed: both inputs carry the
        // same id, because each mount is its own app instance.
        expect(first.find("input").attributes("id")).toBe(second.find("input").attributes("id"));

        await second.find("input").trigger("click");
        await nextTick();

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.httpGet).toHaveBeenCalledWith(expect.stringContaining("/second/options"));
    });

    it("is the control: the FIRST mount still opens from its own input", async () => {
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: 1, label: "Platform" }]));

        const first = mountLazyAt("/first/options");
        mountLazyAt("/second/options");

        await first.find("input").trigger("click");
        await nextTick();

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.httpGet).toHaveBeenCalledWith(expect.stringContaining("/first/options"));
    });
});
