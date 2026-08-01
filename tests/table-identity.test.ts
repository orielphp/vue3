import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import { useOrielTableState, type TableFilterState } from "@/composables/orielTableState";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

type TableState = ReturnType<typeof useOrielTableState>;

interface HostOptions {
    queryStringIdentifier?: string;
    filters?: TableFilterState[];
}

// Mounts a bare host so the composable runs inside a real component instance.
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

/** The URL of the most recent visit, as a searchParams bag. */
function lastParams(): URLSearchParams {
    const calls = hoisted.get.mock.calls;
    const url = calls[calls.length - 1]![0] as string;

    return new URL(url, "http://localhost").searchParams;
}

/**
 * Commits the last visit's URL to the location, which the real router does on
 * navigation and the mock does not. Without it every navigate() re-merges onto
 * the original URL and only the final write survives, which would make a
 * multi-step interaction untestable.
 */
function commitLastNavigation(): void {
    const calls = hoisted.get.mock.calls;

    window.history.replaceState({}, "", calls[calls.length - 1]![0] as string);
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/projects/1/edit");
});

// THE ADDITIVITY PROOF. A table with no identity writes exactly the keys it
// wrote before ADR-0037, so every shipped table's URLs are untouched.

describe("an unnamespaced table (ADR-0037 T1 additivity)", () => {
    it("writes the bare parameter names", () => {
        const state = mountTableState();

        state.toggleSort("title");
        expect(lastParams().get("sort")).toBe("title");
        expect(lastParams().has("tasks[sort]")).toBe(false);

        state.onPage(3);
        expect(lastParams().get("page")).toBe("3");

        state.onPerPage(25);
        expect(lastParams().get("per_page")).toBe("25");

        state.setFilter("status", { value: "open" });
        expect(lastParams().get("filter[status][value]")).toBe("open");
    });
});

describe("a namespaced table (ADR-0037 T1)", () => {
    it("nests every parameter family under its identity", () => {
        const state = mountTableState({ queryStringIdentifier: "tasks" });

        state.toggleSort("title");
        expect(lastParams().get("tasks[sort]")).toBe("title");
        // ...and never writes the bare name it would have collided on.
        expect(lastParams().has("sort")).toBe(false);

        state.onPage(3);
        expect(lastParams().get("tasks[page]")).toBe("3");

        state.onPerPage(25);
        expect(lastParams().get("tasks[per_page]")).toBe("25");
    });

    it("nests a bracketed filter key outside its own brackets", () => {
        // filter[status] must become tasks[filter][status], NOT the
        // unparseable tasks[filter[status]].
        const state = mountTableState({ queryStringIdentifier: "tasks" });

        state.setFilter("status", { value: "open" });

        expect(lastParams().get("tasks[filter][status][value]")).toBe("open");
        expect(lastParams().has("tasks[filter[status][value]]")).toBe(false);
    });

    it("nests the deferred apply batch and the page reset together", () => {
        const state = mountTableState({ queryStringIdentifier: "tasks" });

        state.applyFilters({ status: { value: "done" }, owner: { value: "ada" } });

        const params = lastParams();

        expect(params.get("tasks[filter][status][value]")).toBe("done");
        expect(params.get("tasks[filter][owner][value]")).toBe("ada");
        // The universal page reset is namespaced too, or paging state would
        // leak across the two tables on the very interaction that resets it.
        expect(params.get("tasks[page]")).toBe("1");
        expect(params.has("page")).toBe(false);
    });

    it("clears a namespaced filter by deleting its nested key", () => {
        const state = mountTableState({ queryStringIdentifier: "tasks" });

        window.history.replaceState({}, "", "/projects/1/edit?tasks%5Bfilter%5D%5Bstatus%5D%5Bvalue%5D=open");
        state.setFilter("status", {});

        expect(lastParams().has("tasks[filter][status][value]")).toBe(false);
    });

    it("keeps the explicit-clear form nested for a defaulted filter", () => {
        // ADR-0030 D4: a defaulted filter clears as present-but-empty so the
        // server can tell "cleared" from "no verdict". That dialect has to
        // survive namespacing, or a nested defaulted filter could never clear.
        const state = mountTableState({
            queryStringIdentifier: "tasks",
            filters: [{ name: "status", label: "Status", hasDefault: true }],
        });

        state.setFilter("status", {});

        expect(lastParams().get("tasks[filter][status]")).toBe("");
    });
});

// THE INDEPENDENCE PROOF: a state change on one table leaves the other's
// parameters exactly as they were.

describe("two tables on one page", () => {
    it("leaves the other table parameters untouched on every state change", () => {
        window.history.replaceState(
            {},
            "",
            "/projects/1/edit?sort=-name&page=4&per_page=50&filter%5Bstate%5D%5Bvalue%5D=active",
        );

        const nested = mountTableState({ queryStringIdentifier: "tasks" });

        nested.toggleSort("title");
        commitLastNavigation();
        // Paging LAST: applyFilters resets the page by design (ADR-0012 D7), so
        // asking for page 2 before it would assert the reset, not the paging.
        nested.applyFilters({ status: { value: "done" } });
        commitLastNavigation();
        nested.onPage(2);

        const params = lastParams();

        // The nested table wrote its own state...
        expect(params.get("tasks[sort]")).toBe("title");
        expect(params.get("tasks[page]")).toBe("2");
        expect(params.get("tasks[filter][status][value]")).toBe("done");

        // ...and the parent's survived every one of those writes verbatim.
        expect(params.get("sort")).toBe("-name");
        expect(params.get("page")).toBe("4");
        expect(params.get("per_page")).toBe("50");
        expect(params.get("filter[state][value]")).toBe("active");
    });

    it("leaves the nested table parameters untouched when the parent changes", () => {
        // The converse, so neither direction is assumed from the other.
        window.history.replaceState(
            {},
            "",
            "/projects/1/edit?tasks%5Bsort%5D=title&tasks%5Bpage%5D=3",
        );

        const parent = mountTableState();

        parent.toggleSort("name");
        commitLastNavigation();
        parent.onPerPage(50);

        const params = lastParams();

        expect(params.get("sort")).toBe("name");
        expect(params.get("per_page")).toBe("50");
        expect(params.get("tasks[sort]")).toBe("title");
        expect(params.get("tasks[page]")).toBe("3");
    });
});
