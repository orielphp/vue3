import { router } from "@inertiajs/vue3";
import { useDebounceFn } from "@vueuse/core";
import { getCurrentInstance, inject, ref } from "vue";
import { orielEnvelopePropKey, orielRegionNameKey, orielRegionPropPath } from "./orielPage";

export interface TableSortState {
    column: string;
    direction: "asc" | "desc";
}

export interface TableSearchState {
    enabled: boolean;
    value?: string;
}

export interface TableFilterOption {
    value: string;
    label: string;
}

// A filter's wire object (ADR-0012 D3, broadened by ADR-0030 D7): the select
// is the untyped default; 'ternary' and 'base' ride the type discriminator.
// value is a string for a single select or a ternary ('1'/'0'), a string list
// for multiple(), and true for an active base filter. hasDefault marks a
// defaulted filter, whose clear must write the explicit-clear form
// (filter[name]=) instead of deleting the parameter.
export interface TableFilterState {
    name: string;
    label: string;
    type?: string;
    options?: TableFilterOption[];
    multiple?: boolean;
    toggle?: boolean;
    trueLabel?: string;
    falseLabel?: string;
    placeholder?: string;
    hasDefault?: boolean;
    // The popover combobox (ADR-0031 D7): searchable filters options
    // client-side, optionsUrl serves typed queries from the endpoint.
    searchable?: boolean;
    optionsUrl?: string;
    value?: string | string[] | boolean;
}

// Whether a filter's wire value reads as active (drives the trigger badge, the
// chips row, and the filtered empty state). The badge counts active filters,
// not active values (ADR-0030 D6).
export function isFilterActive(filter: TableFilterState): boolean {
    if (Array.isArray(filter.value)) {
        return filter.value.length > 0;
    }

    return filter.value === true || (typeof filter.value === "string" && filter.value !== "");
}

// A filter's applied value as its URL parameter string, or null when inactive:
// multiple values join on the spatie comma, a base filter's true is the '1'
// activation token.
export function filterParamValue(filter: TableFilterState): string | null {
    if (Array.isArray(filter.value)) {
        return filter.value.length > 0 ? filter.value.join(",") : null;
    }

    if (filter.value === true) {
        return "1";
    }

    return typeof filter.value === "string" && filter.value !== "" ? filter.value : null;
}

// The reactive table props the state machine reads. It is deliberately narrow:
// the composable owns URL query state (sort, page, per page, search, filters)
// and nothing about presentation.
interface TableStateProps {
    sort?: TableSortState;
    search?: TableSearchState;
    filters?: TableFilterState[];
    // Explicit override for a hand-wired mount outside OrielPage (ADR-0021
    // D5); when unset, the injected envelope prop name is used instead.
    envelopePropName?: string;
    // The table's query string identity (ADR-0037 T1). When present, every
    // parameter this composable writes is nested under it, so a second table
    // on the same page cannot collide. When absent, the bare keys are written
    // exactly as before, which is what keeps the change additive.
    queryStringIdentifier?: string;
}

// Typing debounce before the search navigates, so a keystroke does not fire a
// request each time (ADR-0012 D2).
const SEARCH_DEBOUNCE_MS = 400;

/**
 * The single home of a table's URL query state (ADR-0012 D7). Every mutation
 * routes through navigate(), and the universal page reset rule lives here in one
 * place: any change to search, sort, or page size returns the table to page 1,
 * while paging itself sets the page explicitly. Not exported from the package in
 * v1; it is internal to the renderer.
 */
export function useOrielTableState(props: TableStateProps) {
    // Loading is the in-flight moment of a URL-state reload; it drives the
    // skeleton rows and aria-busy (ADR-0011 D7).
    const loading = ref(false);

    // Resolved once here, not inside navigate() (ADR-0021 D5): an explicit
    // override wins, otherwise the envelope prop name OrielPage provided
    // through the injection key. getCurrentInstance() guards the inject()
    // call because this composable is also called directly outside any
    // component instance in a few unit tests, and inject() outside setup()
    // only warns rather than throwing; that call pattern has no instance to
    // inject into anyway, so it is left to fall back to an unscoped visit.
    const propName = props.envelopePropName ?? (getCurrentInstance() ? inject(orielEnvelopePropKey, undefined) : undefined);

    // The enclosing region's name, if this table sits inside one (ADR-0039 R2).
    // Guarded by getCurrentInstance() for the same reason propName is: this
    // composable is called outside any component in a few unit tests.
    //
    // An explicit envelopePropName override wins over a region, because it is
    // the documented escape hatch for a hand-wired mount and a caller naming a
    // prop outright has said what it wants scoped.
    const regionName = props.envelopePropName === undefined && getCurrentInstance()
        ? inject(orielRegionNameKey, undefined)
        : undefined;

    /**
     * What this table's state visit fetches. Three cases, all pinned:
     *
     *  - inside a region: just that region's prop, so the envelope closure never
     *    runs server-side and no other region is touched;
     *  - inside an OrielPage but no region: the envelope, unchanged since
     *    ADR-0021 D5;
     *  - neither: an unscoped full reload, unchanged since before that.
     */
    function scopedProps(): string[] | undefined {
        if (regionName !== undefined) {
            return [orielRegionPropPath(regionName)];
        }

        return propName !== undefined ? [propName] : undefined;
    }

    /**
     * The wire name of a logical parameter (ADR-0037 T1). This is the ONE place
     * the identity is applied, so every mutator below keeps writing the logical
     * names it always wrote and no second namespaced code path exists.
     *
     * An unnamespaced table returns the key untouched. A namespaced one nests
     * it: `sort` becomes `tasks[sort]`, and an already-bracketed key keeps its
     * own brackets on the outside of the new one, so `filter[status]` becomes
     * `tasks[filter][status]` rather than the unparseable `tasks[filter[status]]`.
     */
    function paramName(key: string): string {
        const identifier = props.queryStringIdentifier;

        if (identifier === undefined) {
            return key;
        }

        const bracket = key.indexOf("[");

        return bracket === -1
            ? `${identifier}[${key}]`
            : `${identifier}[${key.slice(0, bracket)}]${key.slice(bracket)}`;
    }

    function navigate(params: Record<string, string | null>): void {
        const url = new URL(window.location.href);

        for (const [logical, value] of Object.entries(params)) {
            const key = paramName(logical);

            if (value === null) {
                url.searchParams.delete(key);
            } else {
                url.searchParams.set(key, value);
            }
        }

        const only = scopedProps();

        router.get(url.pathname + url.search, {}, {
            ...(only !== undefined ? { only } : {}),
            preserveState: true,
            preserveScroll: true,
            // Laravel's `errors` bag is shared through Inertia::always(), so it
            // is resent on every partial INCLUDING this one, resolved from a
            // session whose flashed bag the failing submit already consumed.
            // Without this it comes back empty and the client's shallow prop
            // spread writes that emptiness over the live errors, so sorting a
            // table silently cleared the validation messages on a form beside
            // it. Pre-existing, found while auditing what rides a region visit
            // (ADR-0039 R4), and fixed on every path rather than only the new
            // one: the defect is identical on all three and two behaviours in
            // one composable would be worse than the bug.
            preserveErrors: true,
            onStart: () => {
                loading.value = true;
            },
            onFinish: () => {
                loading.value = false;
            },
        });
    }

    function isSorted(key: string): boolean {
        return props.sort?.column === key;
    }

    function toggleSort(key: string): void {
        const nextDirection = isSorted(key) && props.sort?.direction === "asc" ? "desc" : "asc";

        navigate({ sort: nextDirection === "desc" ? `-${key}` : key, page: "1" });
    }

    /**
     * Sets column and direction outright, rather than cycling from the current
     * state the way a header click does (ADR-0034 L1). The columns-layout sort
     * control names both independently, and passing an undefined column clears
     * the sort back to the table's own default order.
     *
     * Same URL parameter, same page reset, same ADR-0011 server whitelist: this
     * is a second way to write the one sort state, not a second sort state.
     */
    function setSort(key: string | undefined, direction: "asc" | "desc"): void {
        if (key === undefined) {
            navigate({ sort: null, page: "1" });

            return;
        }

        navigate({ sort: direction === "desc" ? `-${key}` : key, page: "1" });
    }

    function onPage(page: number): void {
        navigate({ page: String(page) });
    }

    function onPerPage(value: unknown): void {
        navigate({ per_page: String(value), page: "1" });
    }

    const setSearch = useDebounceFn((term: string): void => {
        navigate({ search: term === "" ? null : term, page: "1" });
    }, SEARCH_DEBOUNCE_MS);

    // The URL form that clears a filter: a defaulted filter must write the
    // explicit-clear form (filter[name]=, present but empty) so the server can
    // tell "cleared" from "no verdict, apply the default"; any other filter
    // keeps the delete-the-parameter behavior (ADR-0030 D4).
    function clearedParam(name: string): string | null {
        const filter = (props.filters ?? []).find((candidate) => candidate.name === name);

        return filter?.hasDefault ? "" : null;
    }

    // A filter travels as the spatie bracket parameter filter[name]=value; an
    // empty selection clears it (per the filter's clear form above).
    function setFilter(name: string, value: string | null): void {
        navigate({ [`filter[${name}]`]: value === null || value === "" ? clearedParam(name) : value, page: "1" });
    }

    // The deferred-application batch (ADR-0030 D5): one navigation carrying
    // every pending filter verdict from the popover's Apply button. A null
    // verdict clears per the filter's clear form.
    function applyFilters(pending: Record<string, string | null>): void {
        const params: Record<string, string | null> = { page: "1" };

        for (const [name, value] of Object.entries(pending)) {
            params[`filter[${name}]`] = value === null || value === "" ? clearedParam(name) : value;
        }

        navigate(params);
    }

    // Clears the search and every filter, returning to page 1. Backs the
    // no-results reset affordance (ADR-0012 D6).
    function resetFilters(): void {
        const params: Record<string, string | null> = { search: null, page: "1" };

        for (const filter of props.filters ?? []) {
            params[`filter[${filter.name}]`] = clearedParam(filter.name);
        }

        navigate(params);
    }

    // Clears every filter but leaves the search term in place, returning to
    // page 1. Backs the active-filter chip row's clear-all, which is scoped to
    // filters alone because the search term keeps its own input (ADR-0012
    // amendment A2).
    function clearFilters(): void {
        const params: Record<string, string | null> = { page: "1" };

        for (const filter of props.filters ?? []) {
            params[`filter[${filter.name}]`] = clearedParam(filter.name);
        }

        navigate(params);
    }

    return { loading, isSorted, toggleSort, setSort, onPage, onPerPage, setSearch, setFilter, applyFilters, resetFilters, clearFilters };
}
