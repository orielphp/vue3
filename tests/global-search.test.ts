import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ADR-0052: the host-mounted global search palette. The transport is the same
// non-visit GET the async options contract uses (ADR-0031), so it is spied the
// same way, behind Inertia's own HTTP client.
const hoisted = vi.hoisted(() => ({
    httpGet: vi.fn((_url: string): Promise<unknown> => Promise.resolve({ groups: [] })),
    // The whole request, so a mutating result action's verb and endpoint can be
    // asserted rather than inferred from the url alone (ADR-0078, rule 9).
    request: vi.fn(),
    visit: vi.fn(),
    toastError: vi.fn(),
    windowOpen: vi.fn(),
}));

vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError } }));

vi.mock("@inertiajs/vue3", () => ({
    http: {
        getClient: () => ({
            request: (config: { url: string; method?: string; data?: unknown }) => {
                hoisted.request(config);

                return hoisted
                    .httpGet(config.url)
                    .then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} }));
            },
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
    hoisted.request.mockReset();
    hoisted.visit.mockReset();
    hoisted.toastError.mockReset();
    hoisted.windowOpen.mockReset();
    vi.stubGlobal("open", hoisted.windowOpen);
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

        // The grid is a separate element INSIDE the panel, and exists only
        // when it has rows. Putting the popup role on the panel itself made
        // the loading and empty states a popup with no children, which axe
        // failed as critical; this assertion is what would have caught it.
        expect(panel.attributes("role")).toBeUndefined();

        // ADR-0078 moved this from listbox to grid, because a listbox option
        // may not carry a focusable descendant and an action is one.
        expect(wrapper.get('[data-slot="global-search-listbox"]').attributes("role")).toBe("grid");

        // ARIA 1.2 makes this a MUST rather than a nicety: combobox's implicit
        // aria-haspopup is `listbox`, so a grid popup that says nothing is
        // telling assistive tech the wrong popup type.
        expect(input.attributes("aria-haspopup")).toBe("grid");

        // Each group is a named row group, taking its name from its own heading.
        const group = wrapper.get('[data-slot="global-search-group"]');
        const heading = wrapper.get('[data-slot="global-search-group-label"]');
        expect(group.attributes("role")).toBe("rowgroup");
        expect(group.attributes("aria-labelledby")).toBe(heading.attributes("id"));

        expect(wrapper.get('[data-slot="global-search-result"]').attributes("role")).toBe("row");
        expect(wrapper.get('[data-slot="global-search-result-title"]').attributes("role")).toBe("gridcell");
    });

    it("points aria-activedescendant at the title CELL of the row the cursor is on", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');
        await input.trigger("keydown", { key: "ArrowDown" });

        // A cell rather than the row, which is the grid role's own guidance
        // ("the element that receives focus SHOULD be a gridcell") and also the
        // better announcement: a row's accessible name concatenates its action
        // labels, so pointing at the row would read the buttons out too.
        const cell = wrapper.findAll('[data-slot="global-search-result-title"]')[0];
        expect(input.attributes("aria-activedescendant")).toBe(cell?.attributes("id"));

        // Selection stays on the ROW, which is where aria-selected belongs.
        expect(wrapper.findAll('[data-slot="global-search-result"]')[0]?.attributes("aria-selected")).toBe("true");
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
        const ids = wrapper.findAll('[data-slot="global-search-result-title"]').map((node) => node.attributes("id"));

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

    it("navigates when the result's own cell is clicked, not the whole row", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        await wrapper.findAll('[data-slot="global-search-result-title"]')[2]?.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledWith("/projects/9");

        // The handler moved off the row deliberately: a row-wide click would
        // swallow a click meant for an action cell inside it.
        hoisted.visit.mockClear();
        await wrapper.findAll('[data-slot="global-search-result"]')[2]?.trigger("click");
        expect(hoisted.visit).not.toHaveBeenCalled();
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

// ---- ADR-0078: actions on a result -------------------------------------

/** The same two groups, but the users each carry a navigating and a mutating action. */
const actionPayload = {
    groups: [
        {
            label: "users",
            results: [
                {
                    title: "Nova Adams",
                    url: "/users/1",
                    actions: [
                        { label: "Edit", url: "/users/1/edit", icon: "check" },
                        { label: "Archive", action: "/users/1/archive", color: "danger" },
                    ],
                },
                { title: "Priya Kapoor", url: "/users/2", actions: [{ label: "Edit", url: "/users/2/edit" }] },
            ],
        },
        // A resource that declares NO actions, which is the common case and the
        // reason the rows are ragged rather than padded.
        { label: "projects", results: [{ title: "Apollo", url: "/projects/9" }] },
    ],
};

/** Dispatches a real cancelable event so preventDefault can be observed. */
function press(wrapper: ReturnType<typeof mountSearch>, key: string): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true });
    wrapper.get('[data-slot="global-search-input"]').element.dispatchEvent(event);

    return event;
}

describe("result actions (ADR-0078)", () => {
    beforeEach(() => {
        hoisted.httpGet.mockResolvedValue(actionPayload);
    });

    it("draws no action cells at all for a resource that declares none", async () => {
        hoisted.httpGet.mockResolvedValue(payload);

        const wrapper = mountSearch();
        await search(wrapper, "a");

        expect(wrapper.findAll('[data-slot="global-search-result-action"]')).toHaveLength(0);

        // Every row still has exactly its own title cell, so a popup with no
        // actions anywhere is structurally what ADR-0052 shipped, just re-roled.
        expect(wrapper.findAll('[data-slot="global-search-result-title"]')).toHaveLength(3);
    });

    it("puts each action in its own gridcell, which is the position an option could not offer", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const cells = wrapper.findAll('[data-slot="global-search-result-action"]');
        expect(cells).toHaveLength(3);
        expect(cells.every((cell) => cell.attributes("role") === "gridcell")).toBe(true);
    });

    it("derives the element from url XOR action rather than letting an author name it", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const controls = wrapper.findAll('[data-slot="global-search-result-action-control"]');

        // Navigating: a real anchor with a real href.
        expect(controls[0]?.element.tagName).toBe("A");
        expect(controls[0]?.attributes("href")).toBe("/users/1/edit");

        // Mutating: a button, and no href to mislead a middle-click.
        expect(controls[1]?.element.tagName).toBe("BUTTON");
        expect(controls[1]?.attributes("href")).toBeUndefined();
    });

    it("keeps every control out of the tab order, because DOM focus never leaves the field", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const controls = wrapper.findAll('[data-slot="global-search-result-action-control"]');
        expect(controls.every((control) => control.attributes("tabindex") === "-1")).toBe(true);
    });

    it("walks the cells of the active row with left and right, wrapping inside that row", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');
        const title = wrapper.findAll('[data-slot="global-search-result-title"]')[0]?.attributes("id");
        const actionCells = wrapper.findAll('[data-slot="global-search-result-action"]');

        await input.trigger("keydown", { key: "ArrowDown" });
        expect(input.attributes("aria-activedescendant")).toBe(title);

        await input.trigger("keydown", { key: "ArrowRight" });
        expect(input.attributes("aria-activedescendant")).toBe(actionCells[0]?.attributes("id"));

        await input.trigger("keydown", { key: "ArrowRight" });
        expect(input.attributes("aria-activedescendant")).toBe(actionCells[1]?.attributes("id"));

        // Wraps back to the row's own cell rather than rolling into the NEXT
        // record's actions, which would be a way to archive the wrong row.
        await input.trigger("keydown", { key: "ArrowRight" });
        expect(input.attributes("aria-activedescendant")).toBe(title);

        await input.trigger("keydown", { key: "ArrowLeft" });
        expect(input.attributes("aria-activedescendant")).toBe(actionCells[1]?.attributes("id"));
    });

    it("re-enters at the title cell after a row move, so a ragged neighbour cannot strand the cursor", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');

        // Row 0 has two actions; walk to its last cell, then move to row 1,
        // which has one, and then to row 2, which has none at all.
        await input.trigger("keydown", { key: "ArrowDown" });
        await input.trigger("keydown", { key: "ArrowRight" });
        await input.trigger("keydown", { key: "ArrowRight" });

        await input.trigger("keydown", { key: "ArrowDown" });
        const titles = wrapper.findAll('[data-slot="global-search-result-title"]');
        expect(input.attributes("aria-activedescendant")).toBe(titles[1]?.attributes("id"));

        // A row with no actions has nowhere to go sideways, and says so by
        // staying put rather than pointing at a cell that does not exist.
        await input.trigger("keydown", { key: "ArrowDown" });
        await input.trigger("keydown", { key: "ArrowRight" });
        expect(input.attributes("aria-activedescendant")).toBe(titles[2]?.attributes("id"));
    });

    it("leaves left and right ALONE when no row is active, so the caret still moves", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        // This is the parity row's inherited falsifier, pinned as a test: the
        // second axis must be opt-in. With no cursor in the popup the keys are
        // ordinary text editing and must not be swallowed.
        expect(press(wrapper, "ArrowLeft").defaultPrevented).toBe(false);
        expect(press(wrapper, "ArrowRight").defaultPrevented).toBe(false);

        // Once a row IS active they belong to the grid, and are swallowed.
        await wrapper.get('[data-slot="global-search-input"]').trigger("keydown", { key: "ArrowDown" });
        expect(press(wrapper, "ArrowRight").defaultPrevented).toBe(true);
        expect(press(wrapper, "ArrowLeft").defaultPrevented).toBe(true);
    });

    it("runs the active ACTION on Enter, and the result only when the result's own cell is active", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const input = wrapper.get('[data-slot="global-search-input"]');

        await input.trigger("keydown", { key: "ArrowDown" });
        await input.trigger("keydown", { key: "ArrowRight" });
        await input.trigger("keydown", { key: "Enter" });

        // The action's url, NOT the result's own /users/1.
        expect(hoisted.visit).toHaveBeenCalledWith("/users/1/edit");
    });

    it("posts a mutating action through the one non-visit seam, with its own verb", async () => {
        const wrapper = mountSearch();
        await search(wrapper, "a");

        const controls = wrapper.findAll('[data-slot="global-search-result-action-control"]');
        await controls[1]?.trigger("click");
        await vi.advanceTimersByTimeAsync(0);

        // Rule 9: the request is asserted, not the DOM. Going through
        // http.getClient() is what carries the XSRF header, which is the
        // ADR-0033 amendment's lesson and does not stop applying out here.
        const write = hoisted.request.mock.calls.map(([config]) => config).find((config) => config.method === "post");

        expect(write).toMatchObject({ method: "post", url: "/users/1/archive" });

        // A write is not a navigation.
        expect(hoisted.visit).not.toHaveBeenCalled();
    });

    it("honours the verb an action declares instead of always posting", async () => {
        hoisted.httpGet.mockResolvedValue({
            groups: [
                {
                    label: "users",
                    results: [{ title: "Nova", url: "/users/1", actions: [{ label: "Bin", action: "/users/1", method: "delete" }] }],
                },
            ],
        });

        const wrapper = mountSearch();
        await search(wrapper, "a");

        await wrapper.get('[data-slot="global-search-result-action-control"]').trigger("click");
        await vi.advanceTimersByTimeAsync(0);

        expect(hoisted.request.mock.calls.map(([config]) => config)).toContainEqual(
            expect.objectContaining({ method: "delete", url: "/users/1" }),
        );
    });

    it("does nothing at all for a disabled action, by keyboard as well as by click", async () => {
        hoisted.httpGet.mockResolvedValue({
            groups: [
                {
                    label: "users",
                    results: [{ title: "Nova", url: "/users/1", actions: [{ label: "Archive", action: "/users/1/archive", disabled: true }] }],
                },
            ],
        });

        const wrapper = mountSearch();
        await search(wrapper, "a");

        const control = wrapper.get('[data-slot="global-search-result-action-control"]');
        expect(control.attributes("aria-disabled")).toBe("true");

        await control.trigger("click");
        await vi.advanceTimersByTimeAsync(0);

        const input = wrapper.get('[data-slot="global-search-input"]');
        await input.trigger("keydown", { key: "ArrowDown" });
        await input.trigger("keydown", { key: "ArrowRight" });
        await input.trigger("keydown", { key: "Enter" });
        await vi.advanceTimersByTimeAsync(0);

        // No write over either path.
        expect(hoisted.request.mock.calls.map(([config]) => config).some((config) => config.method === "post")).toBe(false);
    });

    it("hides a label visually without dropping it, so an icon-only action still says what it does", async () => {
        hoisted.httpGet.mockResolvedValue({
            groups: [
                {
                    label: "users",
                    results: [{ title: "Nova", url: "/users/1", actions: [{ label: "Edit", url: "/e", icon: "check", hiddenLabel: true }] }],
                },
            ],
        });

        const wrapper = mountSearch();
        await search(wrapper, "a");

        const control = wrapper.get('[data-slot="global-search-result-action-control"]');

        // Present in the accessible name, and only visually hidden.
        expect(control.text()).toContain("Edit");
        expect(control.get("span").classes()).toContain("sr-only");
    });

    it("opens a new tab through window.open rather than a visit, and marks the anchor", async () => {
        hoisted.httpGet.mockResolvedValue({
            groups: [
                {
                    label: "users",
                    results: [{ title: "Nova", url: "/users/1", actions: [{ label: "Docs", url: "/docs", urlInNewTab: true }] }],
                },
            ],
        });

        const wrapper = mountSearch();
        await search(wrapper, "a");

        const control = wrapper.get('[data-slot="global-search-result-action-control"]');
        expect(control.attributes("target")).toBe("_blank");
        expect(control.attributes("rel")).toBe("noopener noreferrer");

        await control.trigger("click");

        expect(hoisted.windowOpen).toHaveBeenCalledWith("/docs", "_blank", "noopener");
        expect(hoisted.visit).not.toHaveBeenCalled();
    });

    it("draws the icon, the badge and the tooltip an action declares", async () => {
        hoisted.httpGet.mockResolvedValue({
            groups: [
                {
                    label: "users",
                    results: [
                        {
                            title: "Nova",
                            url: "/users/1",
                            actions: [
                                {
                                    label: "Review",
                                    url: "/r",
                                    icon: "check",
                                    badge: 3,
                                    badgeColor: "warning",
                                    tooltip: "Three items need review",
                                },
                            ],
                        },
                    ],
                },
            ],
        });

        const wrapper = mountSearch();
        await search(wrapper, "a");

        const control = wrapper.get('[data-slot="global-search-result-action-control"]');

        expect(control.attributes("title")).toBe("Three items need review");
        expect(control.find("svg").exists()).toBe(true);
        expect(control.text()).toContain("3");
    });
});

// The three size defaults, asserted in BOTH directions, because none of them
// was pinned before 2026-09-13 and the whole family changed under a green suite.
// That is the gap this test closes as much as the values: a default nothing
// asserts is a default nothing defends, and two of these three were wrong.
//
// v5 at v5.8.1 (`2a8d99a`) lands a result action on Small, because
// `GlobalSearchResult` forces `->defaultSize(Size::Small)` at construction
// (`panels/src/GlobalSearch/GlobalSearchResult.php:27-29`) and `getSize()`
// falls back to it (`actions/src/Concerns/HasSize.php:33-36`). From there its
// button generator derives `IconSize::Small` for the icon and `Size::ExtraSmall`
// for the badge (`support/src/View/Concerns/CanGenerateButtonHtml.php:68,74-77`).
it("defaults the action, icon and badge sizes the way v5 resolves them", async () => {
    hoisted.httpGet.mockResolvedValue({
        groups: [
            {
                label: "users",
                results: [
                    {
                        title: "Nova",
                        url: "/users/1",
                        actions: [
                            { label: "Bare", url: "/b", icon: "check", badge: "3" },
                            { label: "Declared", url: "/d", icon: "check", badge: "3", size: "lg", iconSize: "xs", badgeSize: "md" },
                        ],
                    },
                ],
            },
        ],
    });

    const wrapper = mountSearch();
    await search(wrapper, "a");

    const controls = wrapper.findAll('[data-slot="global-search-result-action-control"]');

    // UNSET takes v5's resolved value. Only `size` and `iconSize` are asserted
    // here, and the omission of `badgeSize` is deliberate rather than an
    // oversight: the vendored badge's cva base already carries `text-xs`
    // (`ui/badge/index.ts:7`), so an unset badge size cannot be distinguished
    // from a resolved `xs` by any assertion, which a mutation check proved by
    // staying green when the default was removed. It is recorded on the type
    // instead of pinned here, because a test that cannot fail is not a pin.
    expect(controls[0]?.classes()).toContain("text-sm");
    // The icon is asserted as a WIDTH class, not a font size. `text-sm` on an
    // <svg> was what shipped until 2026-09-13 and it sized nothing: a lucide
    // icon carries width/height attributes, so the font size it was given was
    // never consulted and the icon painted 24x24 beside 14px text. Found by the
    // rule 3(b) visual pass, not by this suite, which is the second time that
    // has happened on this component after ADR-0078's surfaceColor() gotcha.
    expect(controls[0]?.find("svg").classes()).toContain("size-3.5");
    expect(controls[0]?.find("svg").classes()).not.toContain("text-sm");

    // The other direction: a DECLARED value still wins, so the defaults are a
    // fallback rather than a hard-coded size. Without this half the assertions
    // above would pass just as happily on a renderer that ignored the wire.
    expect(controls[1]?.classes()).toContain("text-lg");
    expect(controls[1]?.find("svg").classes()).toContain("size-3");
    // `badgeSize` IS assertable in this direction, because a declared value has
    // to beat the vendored base class through the cn() merge to be visible at
    // all. So the wire key is proven live even though its default is not.
    expect(wrapper.findAll('[data-slot="badge"]')[1]?.classes()).toContain("text-base");

    // And the old default is GONE rather than merely joined, which is what
    // makes this a repaint: `xs` was the size every result action carried
    // until today and nothing asserted it.
    expect(controls[0]?.classes()).not.toContain("text-xs");
});

// A red-first assertion added after the visual pass caught the defect it
// describes: the action declared `color: "danger"` and rendered the same
// foreground as an uncoloured one. `surfaceColor()` returns a colour as a cva
// VARIANT with an empty `.class`, so reading only `.class` discarded it
// silently. A link is a text surface, so `textColor()` is the resolver. This is
// the condition-true-consequence-false shape again: the colour was declared,
// carried on the wire, read by the template, and applied to nothing.
it("applies a declared colour to the control, not just to the wire", async () => {
    hoisted.httpGet.mockResolvedValue({
        groups: [
            {
                label: "users",
                results: [
                    {
                        title: "Nova",
                        url: "/users/1",
                        actions: [
                            { label: "Plain", url: "/p" },
                            { label: "Risky", url: "/r", color: "danger" },
                            { label: "Muted", url: "/m", color: "gray" },
                        ],
                    },
                ],
            },
        ],
    });

    const wrapper = mountSearch();
    await search(wrapper, "a");

    const controls = wrapper.findAll('[data-slot="global-search-result-action-control"]');

    // An uncoloured control inherits, which is the documented default. The
    // check is against the semantic TOKENS rather than any `text-` class,
    // because the size tuner emits one on every control (`text-sm` by default
    // since 2026-09-13; this comment said `text-xs` and was corrected with the
    // default rather than left to rot).
    const COLOUR_TOKENS = ["text-destructive", "text-muted-foreground", "text-success", "text-warning", "text-info"];
    expect(controls[0]?.classes().filter((c) => COLOUR_TOKENS.includes(c))).toEqual([]);

    // A coloured one carries the semantic token, and the two colours differ
    // from each other as well as from the default: asserting only "has some
    // text- class" would pass on a renderer that mapped every colour to one.
    expect(controls[1]?.classes()).toContain("text-destructive");
    expect(controls[2]?.classes()).toContain("text-muted-foreground");
});
