import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ADR-0052: the host-mounted global search palette. The transport is the same
// non-visit GET the async options contract uses (ADR-0031), so it is spied the
// same way, behind Inertia's own HTTP client.
const hoisted = vi.hoisted(() => ({
    httpGet: vi.fn((_url: string): Promise<unknown> => Promise.resolve({ groups: [] })),
    visit: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError } }));

vi.mock("@inertiajs/vue3", () => ({
    http: {
        getClient: () => ({
            request: ({ url }: { url: string }) =>
                hoisted.httpGet(url).then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
        }),
    },
    router: { visit: hoisted.visit },
    usePage: () => ({ props: {} }),
}));

import OrielGlobalSearch from "@/components/OrielGlobalSearch.vue";
import { tolerantGroups } from "@/composables/orielGlobalSearch";
import { installConsoleGuard } from "./console-guard";

const console_ = installConsoleGuard();

const URL = "/oriel/search";

const payload = {
    groups: [
        {
            label: "users",
            results: [
                { title: "Nova Adams", url: "/users/1", details: { Team: "Platform" } },
                { title: "Priya Kapoor", url: "/users/2", details: { Team: "Payments" } },
            ],
        },
        // The details-ABSENT branch, which canonical minimisation makes the
        // ordinary case for a resource that declares none.
        { label: "projects", results: [{ title: "Apollo", url: "/projects/9" }] },
    ],
};

function mountSearch(props: Record<string, unknown> = {}) {
    return mount(OrielGlobalSearch, { props: { url: URL, ...props }, attachTo: document.body });
}

/** Types a term and lets the debounce elapse. */
async function search(wrapper: ReturnType<typeof mountSearch>, term: string): Promise<void> {
    const input = wrapper.get('[data-slot="global-search-input"]');
    await input.trigger("focus");
    await input.setValue(term);
    await vi.advanceTimersByTimeAsync(600);
    await nextTick();
}

beforeEach(() => {
    vi.useFakeTimers();
    hoisted.httpGet.mockReset().mockResolvedValue(payload);
    hoisted.visit.mockReset();
    hoisted.toastError.mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("tolerantGroups", () => {
    it("drops malformed entries and keeps the valid remainder", () => {
        const groups = tolerantGroups({
            groups: [
                { label: "users", results: [{ title: "Ok", url: "/u/1" }, { title: 42, url: "/u/2" }, { url: "/u/3" }] },
                { label: 7, results: [] },
                { results: [] },
            ],
        });

        expect(groups).toEqual([{ label: "users", results: [{ title: "Ok", url: "/u/1", details: undefined }] }]);

        // The tolerance is meant to be LOUD in dev, so the warning is asserted
        // rather than merely permitted.
        expect(console_.warn).toHaveBeenCalledWith(expect.stringContaining("4 malformed entries"));
        console_.warn.mockClear();
    });

    it("returns nothing for a body that is not the grouped shape, without throwing", () => {
        expect(tolerantGroups(null)).toEqual([]);
        expect(tolerantGroups({ groups: "nope" })).toEqual([]);
        expect(tolerantGroups([])).toEqual([]);

        expect(console_.warn).toHaveBeenCalledWith(expect.stringContaining("no groups array"));
        console_.warn.mockClear();
    });

    it("omits a group whose every result was malformed rather than sending an empty one", () => {
        expect(tolerantGroups({ groups: [{ label: "users", results: [{ url: "/u/1" }] }] })).toEqual([]);

        expect(console_.warn).toHaveBeenCalledWith(expect.stringContaining("1 malformed entry"));
        console_.warn.mockClear();
    });
});

describe("the request", () => {
    it("fires ONE request for a settled term rather than one per keystroke", async () => {
        const wrapper = mountSearch();
        const input = wrapper.get('[data-slot="global-search-input"]');

        await input.trigger("focus");
        await input.setValue("N");
        await input.setValue("No");
        await input.setValue("Nov");
        await input.setValue("Nova");
        await vi.advanceTimersByTimeAsync(600);

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.httpGet).toHaveBeenCalledWith(`${URL}?search=Nova`);
    });

    it("uses v5's own 500ms default: nothing has left at 400ms", async () => {
        const wrapper = mountSearch();
        const input = wrapper.get('[data-slot="global-search-input"]');

        await input.trigger("focus");
        await input.setValue("Nova");
        await vi.advanceTimersByTimeAsync(400);

        expect(hoisted.httpGet).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(200);

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
    });

    it("encodes the term rather than pasting it into the query string", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a&b c");

        expect(hoisted.httpGet).toHaveBeenCalledWith(`${URL}?search=a%26b%20c`);
    });

    it("never fires for a blank or whitespace-only term", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "   ");

        expect(hoisted.httpGet).not.toHaveBeenCalled();
    });
});

describe("the results", () => {
    it("groups results under the resource label and renders details only where they exist", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const labels = wrapper.findAll('[data-slot="global-search-group-label"]').map((node) => node.text());
        expect(labels).toEqual(["users", "projects"]);

        // The heading is CAPITALIZED at the presentation layer and the label data
        // stays exactly as the resource derived it, which is what v5 does too:
        // `.fi-global-search-result-group-header` carries Tailwind's `capitalize`
        // (verified at v5.7.5) over a `getPluralModelLabel()` that is lowercase.
        // The text above is the data half of that claim; this is the styling half.
        expect(wrapper.get('[data-slot="global-search-group-label"]').classes()).toContain("capitalize");

        const details = wrapper.findAll('[data-slot="global-search-result-details"]');
        expect(details).toHaveLength(2);
        expect(details[0]?.text()).toContain("Team: Platform");

        // Apollo carries no details, so its result renders no details element at
        // all rather than an empty one.
        const results = wrapper.findAll('[data-slot="global-search-result"]');
        expect(results).toHaveLength(3);
        expect(results[2]?.find('[data-slot="global-search-result-details"]').exists()).toBe(false);
    });

    it("shows the loading state before the answer and the empty state after an empty one", async () => {
        const wrapper = mountSearch();
        const input = wrapper.get('[data-slot="global-search-input"]');

        await input.trigger("focus");
        await input.setValue("Nova");
        await nextTick();

        expect(wrapper.find('[data-slot="global-search-loading"]').exists()).toBe(true);

        hoisted.httpGet.mockResolvedValue({ groups: [] });
        await vi.advanceTimersByTimeAsync(600);
        await nextTick();

        expect(wrapper.find('[data-slot="global-search-loading"]').exists()).toBe(false);
        expect(wrapper.get('[data-slot="global-search-empty"]').text()).toBe("No search results found.");

        // No listbox at all in a state that has no options to put in one.
        expect(wrapper.find('[data-slot="global-search-listbox"]').exists()).toBe(false);
    });
});

describe("the accessibility contract", () => {
    it("wires the combobox pattern v5 has none of", async () => {
        const wrapper = mountSearch();
        const input = wrapper.get('[data-slot="global-search-input"]');

        expect(input.attributes("role")).toBe("combobox");
        expect(input.attributes("aria-expanded")).toBe("false");
        expect(input.attributes("aria-autocomplete")).toBe("list");
        expect(input.attributes("aria-activedescendant")).toBeUndefined();

        await search(wrapper, "a");

        const panel = wrapper.get('[data-slot="global-search-results"]');
        expect(input.attributes("aria-expanded")).toBe("true");
        expect(input.attributes("aria-controls")).toBe(panel.attributes("id"));

        // The listbox is a separate element INSIDE the panel, and exists only
        // when it has options. Putting role="listbox" on the panel itself made
        // the loading and empty states a listbox with no children, which axe
        // failed as critical; this assertion is what would have caught it.
        expect(panel.attributes("role")).toBeUndefined();
        expect(wrapper.get('[data-slot="global-search-listbox"]').attributes("role")).toBe("listbox");

        // Each group is a named region, taking its name from its own heading.
        const group = wrapper.get('[data-slot="global-search-group"]');
        const heading = wrapper.get('[data-slot="global-search-group-label"]');
        expect(group.attributes("role")).toBe("group");
        expect(group.attributes("aria-labelledby")).toBe(heading.attributes("id"));

        expect(wrapper.get('[data-slot="global-search-result"]').attributes("role")).toBe("option");
    });

    it("points aria-activedescendant at the option the cursor is on", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');
        await input.trigger("keydown", { key: "ArrowDown" });

        const first = wrapper.findAll('[data-slot="global-search-result"]')[0];
        expect(input.attributes("aria-activedescendant")).toBe(first?.attributes("id"));
        expect(first?.attributes("aria-selected")).toBe("true");
    });

    it("announces the result count in a live region", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const status = wrapper.get('[data-slot="global-search-status"]');
        expect(status.attributes("aria-live")).toBe("polite");
        expect(status.text()).toBe("3 results");
    });

    it("announces the singular form for exactly one result", async () => {
        hoisted.httpGet.mockResolvedValue({ groups: [{ label: "users", results: [{ title: "Solo", url: "/u/1" }] }] });

        const wrapper = mountSearch();
        await search(wrapper, "solo");

        expect(wrapper.get('[data-slot="global-search-status"]').text()).toBe("1 result");
    });
});

describe("the keyboard model", () => {
    it("walks results across group boundaries and wraps at both ends", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');
        const ids = wrapper.findAll('[data-slot="global-search-result"]').map((node) => node.attributes("id"));

        await input.trigger("keydown", { key: "ArrowDown" });
        await input.trigger("keydown", { key: "ArrowDown" });
        // The third option lives in the SECOND group, so this step is the one
        // that proves the walk is flat rather than per group.
        await input.trigger("keydown", { key: "ArrowDown" });
        expect(input.attributes("aria-activedescendant")).toBe(ids[2]);

        await input.trigger("keydown", { key: "ArrowDown" });
        expect(input.attributes("aria-activedescendant")).toBe(ids[0]);

        await input.trigger("keydown", { key: "ArrowUp" });
        expect(input.attributes("aria-activedescendant")).toBe(ids[2]);
    });

    it("navigates to the active result's url on Enter", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');
        await input.trigger("keydown", { key: "ArrowDown" });
        await input.trigger("keydown", { key: "ArrowDown" });
        await input.trigger("keydown", { key: "Enter" });

        expect(hoisted.visit).toHaveBeenCalledWith("/users/2");
    });

    it("leaves Enter alone when no result is active, so a surrounding form still submits", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        await wrapper.get('[data-slot="global-search-input"]').trigger("keydown", { key: "Enter" });

        expect(hoisted.visit).not.toHaveBeenCalled();
    });

    it("navigates on click", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        await wrapper.findAll('[data-slot="global-search-result"]')[2]?.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledWith("/projects/9");
    });

    it("closes on the first Escape and clears the term on the second", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');
        await input.trigger("keydown", { key: "Escape" });

        expect(wrapper.find('[data-slot="global-search-results"]').exists()).toBe(false);
        expect((input.element as HTMLInputElement).value).toBe("a");

        await input.trigger("keydown", { key: "Escape" });
        await nextTick();

        expect((input.element as HTMLInputElement).value).toBe("");
    });

    it("drops the cursor when a new result set arrives, so it cannot point at a stale option", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');
        await input.trigger("keydown", { key: "ArrowDown" });
        expect(input.attributes("aria-activedescendant")).toBeDefined();

        hoisted.httpGet.mockResolvedValue({ groups: [{ label: "users", results: [{ title: "Other", url: "/u/7" }] }] });
        await search(wrapper, "other");

        expect(input.attributes("aria-activedescendant")).toBeUndefined();
    });
});

describe("the open shortcut", () => {
    it("registers NO global listener by default, matching v5's empty keyBindings", async () => {
        const add = vi.spyOn(document, "addEventListener");
        mountSearch();

        expect(add.mock.calls.filter(([type]) => type === "keydown")).toHaveLength(0);

        add.mockRestore();
    });

    it("focuses the input on an opted-in binding", async () => {
        const wrapper = mountSearch({ keyBindings: ["meta+k"] });

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, cancelable: true }));
        await nextTick();

        expect(document.activeElement).toBe(wrapper.get('[data-slot="global-search-input"]').element);
    });

    it("ignores the same key without its modifier", async () => {
        const wrapper = mountSearch({ keyBindings: ["meta+k"] });

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", cancelable: true }));
        await nextTick();

        expect(document.activeElement).not.toBe(wrapper.get('[data-slot="global-search-input"]').element);
    });
});

// ---- ADR-0071: the field suffix ----
//
// v5's two methods write ONE property, so an explicit suffix and a derived one
// are the same slot with two ways to fill it, and the last call wins. Here they
// are two props, so the precedence has to be asserted rather than inherited.
// The derivation itself is the deliberate divergence: v5 resolves the platform
// SERVER side from the User-Agent and returns nothing at all for a UA it does
// not recognise, which a renderer has no reason to reproduce.
describe("the field suffix (ADR-0071)", () => {
    const platform = Object.getOwnPropertyDescriptor(window.navigator, "platform");

    function pretendPlatform(value: string): void {
        Object.defineProperty(window.navigator, "platform", { value, configurable: true });
    }

    afterEach(() => {
        if (platform !== undefined) {
            Object.defineProperty(window.navigator, "platform", platform);
        }
    });

    it("draws no suffix by default, which is v5's default too", () => {
        const wrapper = mountSearch();

        expect(wrapper.find('[data-slot="global-search-suffix"]').exists()).toBe(false);
    });

    it("draws an explicit suffix verbatim", () => {
        const wrapper = mountSearch({ suffix: "⌘K" });

        expect(wrapper.get('[data-slot="global-search-suffix"]').text()).toBe("⌘K");
    });

    it("derives the suffix from the first key binding, in glyphs, on a Mac", () => {
        pretendPlatform("MacIntel");
        const wrapper = mountSearch({ keyBindings: ["meta+k", "ctrl+k"], keyBindingSuffix: true });

        expect(wrapper.get('[data-slot="global-search-suffix"]').text()).toBe("⌘K");
    });

    // Deliberate divergence, recorded: v5 uppercases the WHOLE derived string
    // (`->upper()`), so it renders "CTRL+K" on Windows and "⌘+K" on a Mac.
    // Neither is the platform's own convention for writing a shortcut, and this
    // is chrome a reader reads rather than a behaviour anything depends on.
    it("derives a named shortcut off a Mac, where a glyph would mean nothing", () => {
        pretendPlatform("Win32");
        const wrapper = mountSearch({ keyBindings: ["ctrl+k"], keyBindingSuffix: true });

        expect(wrapper.get('[data-slot="global-search-suffix"]').text()).toBe("Ctrl+K");
    });

    it("still derives on a platform v5 gives up on, which is the divergence", () => {
        // v5's Platform::detect() has three substring checks and returns
        // Platform::Other for everything else, and Other renders NO suffix at
        // all. A renderer knows what it is running on.
        pretendPlatform("FreeBSD amd64");
        const wrapper = mountSearch({ keyBindings: ["ctrl+k"], keyBindingSuffix: true });

        expect(wrapper.get('[data-slot="global-search-suffix"]').text()).toBe("Ctrl+K");
    });

    it("lets an explicit suffix win over the derived one, as v5's last-call-wins does", () => {
        pretendPlatform("MacIntel");
        const wrapper = mountSearch({ keyBindings: ["meta+k"], keyBindingSuffix: true, suffix: "Search" });

        expect(wrapper.get('[data-slot="global-search-suffix"]').text()).toBe("Search");
    });

    it("derives nothing when the flag is on but no binding was declared", () => {
        const wrapper = mountSearch({ keyBindingSuffix: true });

        expect(wrapper.find('[data-slot="global-search-suffix"]').exists()).toBe(false);
    });

    it("hides the suffix from assistive tech and states the shortcut through aria-keyshortcuts instead", () => {
        pretendPlatform("MacIntel");
        const wrapper = mountSearch({ keyBindings: ["meta+k", "ctrl+k"], keyBindingSuffix: true });

        expect(wrapper.get('[data-slot="global-search-suffix"]').attributes("aria-hidden")).toBe("true");
        expect(wrapper.get('[data-slot="global-search-input"]').attributes("aria-keyshortcuts")).toBe("Meta+K Control+K");
    });

    it("states the shortcut even with no suffix drawn, because the two are separate concerns", () => {
        const wrapper = mountSearch({ keyBindings: ["meta+k"] });

        expect(wrapper.find('[data-slot="global-search-suffix"]').exists()).toBe(false);
        expect(wrapper.get('[data-slot="global-search-input"]').attributes("aria-keyshortcuts")).toBe("Meta+K");
    });

    it("omits aria-keyshortcuts entirely when nothing is bound, which is the positive control's other half", () => {
        const wrapper = mountSearch();

        expect(wrapper.get('[data-slot="global-search-input"]').attributes("aria-keyshortcuts")).toBeUndefined();
    });

    it("reserves room for the suffix so a long query never runs under it", () => {
        const wrapper = mountSearch({ suffix: "⌘K" });

        expect(wrapper.get('[data-slot="global-search-input"]').classes()).toContain("pe-16");
        // The positive control: without a suffix the field keeps its full width
        // rather than reserving space for something that is not drawn.
        expect(mountSearch().get('[data-slot="global-search-input"]').classes()).not.toContain("pe-16");
    });
});
