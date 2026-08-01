import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import { filterFields, isFilterActive, useOrielTableState, type TableFilterState } from "@/composables/orielTableState";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

type TableState = ReturnType<typeof useOrielTableState>;

interface HostOptions {
    queryStringIdentifier?: string;
    filters?: TableFilterState[];
    columnSearches?: Record<string, string>;
}

// Mounts a bare host so the composable runs inside a real component instance,
// following the table-identity.test.ts idiom.
function mountTableState(options: HostOptions = {}): TableState {
    let state!: TableState;

    const Host = defineComponent({
        setup() {
            state = useOrielTableState(options);

            return () => null;
        },
    });

    mount(Host);

    return state;
}

/** The URL of the visit at the given call index, as a searchParams bag. */
function paramsAt(index: number): URLSearchParams {
    const calls = hoisted.get.mock.calls;
    const url = calls[index]![0] as string;

    return new URL(url, "http://localhost").searchParams;
}

/** The URL of the most recent visit, as a searchParams bag. */
function lastParams(): URLSearchParams {
    return paramsAt(hoisted.get.mock.calls.length - 1);
}

/**
 * Commits the last visit's URL to the location, which the real router does on
 * navigation and the mock does not. Without it every navigate() re-merges onto
 * the original URL and only the final write survives.
 */
function commitLastNavigation(): void {
    const calls = hoisted.get.mock.calls;

    window.history.replaceState({}, "", calls[calls.length - 1]![0] as string);
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/projects/1/edit");
});

// Every field form the server now expects, field-keyed under filter[name]
// (ADR-0051 D1/D4a, BREAKING): base, ternary, single select, multiple select
// as a real bracketed array, and a filter carrying its own schema.

describe("field-keyed filter dialect (ADR-0051 D1/D4a)", () => {
    it("writes a base filter's isActive field", () => {
        const state = mountTableState();

        state.setFilter("published", { isActive: "1" });

        expect(lastParams().get("filter[published][isActive]")).toBe("1");
    });

    it("writes a ternary filter's value field", () => {
        const state = mountTableState();

        state.setFilter("active", { value: "0" });

        expect(lastParams().get("filter[active][value]")).toBe("0");
    });

    it("writes a single select filter's value field", () => {
        const state = mountTableState();

        state.setFilter("role", { value: "admin" });

        expect(lastParams().get("filter[role][value]")).toBe("admin");
    });

    it("writes a multiple select filter's values as a repeated bracketed array, not a comma join", () => {
        const state = mountTableState();

        state.setFilter("role", { values: ["admin", "member"] });

        expect(lastParams().getAll("filter[role][values][]")).toEqual(["admin", "member"]);
        expect(lastParams().has("filter[role][values]")).toBe(false);
    });

    it("writes one key per field for a filter carrying its own schema", () => {
        const state = mountTableState();

        state.setFilter("published", { from: "2026-02-01", to: "2026-02-14" });

        expect(lastParams().get("filter[published][from]")).toBe("2026-02-01");
        expect(lastParams().get("filter[published][to]")).toBe("2026-02-14");
    });
});

// The subtree drop: every mutator removes a filter's whole prior field set
// before writing its new one, so a narrowed selection or an outright clear
// never leaves a stale field parameter sitting beside the new state.

describe("the subtree drop on a filter mutation (ADR-0051)", () => {
    it("leaves no stale array entry when a multiple selection narrows from two members to one", () => {
        window.history.replaceState(
            {},
            "",
            "/projects/1/edit?filter%5Brole%5D%5Bvalues%5D%5B%5D=admin&filter%5Brole%5D%5Bvalues%5D%5B%5D=member",
        );
        const state = mountTableState();

        state.setFilter("role", { values: ["member"] });

        expect(lastParams().getAll("filter[role][values][]")).toEqual(["member"]);
    });

    it("leaves no field params behind when a filter without a default is cleared outright", () => {
        window.history.replaceState(
            {},
            "",
            "/projects/1/edit?filter%5Brole%5D%5Bvalues%5D%5B%5D=admin&filter%5Brole%5D%5Bvalues%5D%5B%5D=member",
        );
        const state = mountTableState();

        state.setFilter("role", {});

        expect(lastParams().has("filter[role][values][]")).toBe(false);
        expect(lastParams().has("filter[role]")).toBe(false);
    });

    it("keeps the explicit-clear form for a hasDefault filter instead of deleting it outright", () => {
        window.history.replaceState({}, "", "/projects/1/edit?filter%5Bstatus%5D%5Bvalue%5D=open");
        const state = mountTableState({ filters: [{ name: "status", label: "Status", hasDefault: true }] });

        state.setFilter("status", {});

        expect(lastParams().get("filter[status]")).toBe("");
        expect(lastParams().has("filter[status][value]")).toBe(false);
    });
});

// Namespacing (ADR-0037 T1) has to carry the new field-keyed dialect the same
// way it always carried the old one: nested outside its own brackets, not
// inside them.

describe("namespacing carries the field-keyed dialect (ADR-0037 T1 x ADR-0051)", () => {
    it("nests a multiple select's repeated array under the table identity", () => {
        const state = mountTableState({ queryStringIdentifier: "tasks" });

        state.setFilter("role", { values: ["admin", "member"] });

        expect(lastParams().getAll("tasks[filter][role][values][]")).toEqual(["admin", "member"]);
        expect(lastParams().has("filter[role][values][]")).toBe(false);
    });

    it("nests a per-column search under the table identity", () => {
        vi.useFakeTimers();

        try {
            const state = mountTableState({ queryStringIdentifier: "tasks" });

            state.setColumnSearch("email", "ada");
            vi.advanceTimersByTime(400);

            expect(lastParams().get("tasks[column_search][email]")).toBe("ada");
            expect(lastParams().has("column_search[email]")).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("isFilterActive and filterFields (ADR-0051)", () => {
    it("reads a scalar field as active only when it holds a non-empty string", () => {
        expect(isFilterActive({ name: "a", label: "A", value: { isActive: "1" } })).toBe(true);
        expect(isFilterActive({ name: "a", label: "A", value: { value: "" } })).toBe(false);
        expect(isFilterActive({ name: "a", label: "A" })).toBe(false);
    });

    it("reads an array field as active only when it holds at least one member", () => {
        expect(isFilterActive({ name: "a", label: "A", value: { values: [] } })).toBe(false);
        expect(isFilterActive({ name: "a", label: "A", value: { values: ["admin"] } })).toBe(true);
    });

    it("returns the applied field map, or {} when nothing is applied", () => {
        expect(filterFields({ name: "a", label: "A", value: { value: "admin" } })).toEqual({ value: "admin" });
        expect(filterFields({ name: "a", label: "A" })).toEqual({});
    });
});

// Per-column search shares the table's one debounce constant, but a naive
// shared debounced function would let the last-typed column key win and
// silently drop every other key touched in the same window. Two distinct
// keys both landing is the proof that each key debounces independently.

describe("per-column search debounce (ADR-0051)", () => {
    it("debounces typing into a single navigate per column, carrying the term and a page reset", () => {
        vi.useFakeTimers();

        try {
            const state = mountTableState();

            state.setColumnSearch("email", "a");
            state.setColumnSearch("email", "ad");

            expect(hoisted.get).not.toHaveBeenCalled();

            vi.advanceTimersByTime(400);

            expect(hoisted.get).toHaveBeenCalledTimes(1);
            expect(lastParams().get("column_search[email]")).toBe("ad");
            expect(lastParams().get("page")).toBe("1");
        } finally {
            vi.useRealTimers();
        }
    });

    it("debounces two distinct column keys independently, both landing rather than the last key winning", () => {
        vi.useFakeTimers();

        try {
            const state = mountTableState();

            state.setColumnSearch("email", "ada");
            state.setColumnSearch("name", "eve");

            expect(hoisted.get).not.toHaveBeenCalled();

            vi.advanceTimersByTime(400);

            expect(hoisted.get).toHaveBeenCalledTimes(2);

            const written = [paramsAt(0), paramsAt(1)];
            expect(written.some((params) => params.get("column_search[email]") === "ada")).toBe(true);
            expect(written.some((params) => params.get("column_search[name]") === "eve")).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("clears a column search when the term is emptied", () => {
        vi.useFakeTimers();

        try {
            window.history.replaceState({}, "", "/projects/1/edit?column_search%5Bemail%5D=ada");
            const state = mountTableState();

            state.setColumnSearch("email", "");
            vi.advanceTimersByTime(400);

            expect(lastParams().has("column_search[email]")).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });
});

// resetFilters backs the no-results reset affordance, so it has to clear
// column search too, or a leftover column term leaves the table empty after
// the reader asked for everything back. clearFilters is scoped to filters
// alone (ADR-0012 amendment A2) and must leave column search untouched.

describe("resetFilters clears column search; clearFilters does not (ADR-0051)", () => {
    const filters: TableFilterState[] = [{ name: "role", label: "Role" }];
    const columnSearches = { email: "ada", name: "eve" };

    function seedAppliedState(): void {
        window.history.replaceState(
            {},
            "",
            "/projects/1/edit?search=foo&filter%5Brole%5D%5Bvalue%5D=admin&column_search%5Bemail%5D=ada&column_search%5Bname%5D=eve",
        );
    }

    it("resetFilters clears the global search, every filter, and every column search", () => {
        seedAppliedState();
        const state = mountTableState({ filters, columnSearches });

        state.resetFilters();

        const params = lastParams();

        expect(params.has("search")).toBe(false);
        expect(params.has("filter[role][value]")).toBe(false);
        expect(params.has("column_search[email]")).toBe(false);
        expect(params.has("column_search[name]")).toBe(false);
        expect(params.get("page")).toBe("1");
    });

    it("clearFilters clears every filter but leaves the search term and every column search untouched", () => {
        seedAppliedState();
        const state = mountTableState({ filters, columnSearches });

        state.clearFilters();

        const params = lastParams();

        expect(params.has("filter[role][value]")).toBe(false);
        expect(params.get("search")).toBe("foo");
        expect(params.get("column_search[email]")).toBe("ada");
        expect(params.get("column_search[name]")).toBe("eve");
        expect(params.get("page")).toBe("1");
    });
});

// The universal page reset rule (ADR-0012 D7) applies to every mutator this
// ADR touches, same as it already did before it.

describe("the page reset on every ADR-0051 mutator", () => {
    it("resets to page 1 on setFilter", () => {
        window.history.replaceState({}, "", "/projects/1/edit?page=7");
        const state = mountTableState();

        state.setFilter("role", { value: "admin" });

        expect(lastParams().get("page")).toBe("1");
    });

    it("resets to page 1 on applyFilters", () => {
        window.history.replaceState({}, "", "/projects/1/edit?page=7");
        const state = mountTableState();

        state.applyFilters({ role: { value: "admin" }, status: { isActive: "1" } });

        expect(lastParams().get("page")).toBe("1");
    });

    it("resets to page 1 on resetFilters", () => {
        window.history.replaceState({}, "", "/projects/1/edit?page=7");
        const state = mountTableState();

        state.resetFilters();

        expect(lastParams().get("page")).toBe("1");
    });

    it("resets to page 1 on clearFilters", () => {
        window.history.replaceState({}, "", "/projects/1/edit?page=7");
        const state = mountTableState();

        state.clearFilters();

        expect(lastParams().get("page")).toBe("1");
    });

    it("resets to page 1 on setColumnSearch, once its debounce lands", () => {
        vi.useFakeTimers();

        try {
            window.history.replaceState({}, "", "/projects/1/edit?page=7");
            const state = mountTableState();

            state.setColumnSearch("email", "ada");
            vi.advanceTimersByTime(400);

            expect(lastParams().get("page")).toBe("1");
        } finally {
            vi.useRealTimers();
        }
    });
});

// applyFilters carries every pending filter's field map in one navigation,
// same subtree-drop rules per filter as setFilter.

describe("applyFilters batches every pending filter's field map (ADR-0030 D5 x ADR-0051)", () => {
    it("writes every filter's fields and clears one that resolved to nothing, in a single navigation", () => {
        window.history.replaceState(
            {},
            "",
            "/projects/1/edit?filter%5Bstatus%5D%5Bvalue%5D=open",
        );
        const state = mountTableState();

        state.applyFilters({ role: { values: ["admin", "member"] }, status: {} });

        expect(hoisted.get).toHaveBeenCalledTimes(1);

        const params = lastParams();

        expect(params.getAll("filter[role][values][]")).toEqual(["admin", "member"]);
        expect(params.has("filter[status][value]")).toBe(false);
        expect(params.has("filter[status]")).toBe(false);
        expect(params.get("page")).toBe("1");
    });
});

// A no-op regression guard: an unrelated call between two mutations does not
// clobber the other table's independence proof already covered by
// table-identity.test.ts, but commitLastNavigation is exercised here so a
// multi-step interaction on one table composes correctly too.

describe("sequential mutations compose on one table", () => {
    it("keeps a later mutation's subtree drop scoped to its own filter", () => {
        const state = mountTableState();

        state.setFilter("role", { values: ["admin", "member"] });
        commitLastNavigation();

        state.setFilter("status", { value: "open" });

        const params = lastParams();

        expect(params.getAll("filter[role][values][]")).toEqual(["admin", "member"]);
        expect(params.get("filter[status][value]")).toBe("open");
    });
});
