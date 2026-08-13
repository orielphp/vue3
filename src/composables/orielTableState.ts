import { router } from "@inertiajs/vue3";
import { useDebounceFn } from "@vueuse/core";
import { getCurrentInstance, inject, ref } from "vue";
import { type FilterParamValue, flattenParams } from "@/lib/filterParams";
import type { WireNode } from "@/lib/ruleTree";
import type { OrielNode } from "@/protocol";
import { orielEnvelopePropKey, orielRegionNameKey, orielRegionPropPath } from "./orielPage";

export interface TableSortState {
    column: string;
    direction: "asc" | "desc";
}

/**
 * The ACTIVE grouping (ADR-0058 D1). Shaped like the sort state because it
 * answers the same question, and carrying the collapse flags because only one
 * group is ever active, so they cannot vary between descriptors.
 */
export interface TableGroupState {
    key: string;
    direction?: "asc" | "desc";
    collapsible?: true;
    collapsedByDefault?: true;
}

/** One CONTIGUOUS run of records on this page, sharing a group key. */
export interface TableGroupDescriptor {
    key: string;
    title: string;
    count: number;
    description?: string;
    /** The run carried over from the previous page (ADR-0058 D2). */
    continued?: true;
}

export interface TableGroupOption {
    value: string;
    label: string;
}

export interface TableSearchState {
    enabled: boolean;
    value?: string;
}

export interface TableFilterOption {
    value: string;
    label: string;
}

// A filter's field, keyed under its own Filament v5 field name (ADR-0051
// D1/D4a, BREAKING): a string for a scalar field (a base filter's `isActive`,
// a ternary or single select's `value`, one field of a filter's own schema),
// a string array for a multiple select's `values`, or null when that field
// carries nothing.
//
// ADR-0054 D4a adds the fourth: a RULE TREE, the first filter value that is
// neither a scalar nor a list of them. It is spelled as its own member rather
// than by widening the type to `unknown`, because every reader below branches
// on the shape and a widened type would have silently admitted anything while
// the branches kept handling three cases.
export type FilterFieldValue = string | string[] | null | WireNode[];

// The field map a filter's wire `value` now is: one entry per Filament field
// name, e.g. { isActive: '1' }, { value: '0' }, { values: ['admin', 'member'] },
// or { from: '2026-02-01', to: '2026-02-14' } for a filter with its own schema.
export type FilterFields = Record<string, FilterFieldValue>;

// A filter's wire object (ADR-0012 D3, broadened by ADR-0030 D7, re-keyed by
// ADR-0051 D1/D4a): the select is the untyped default; 'ternary' and 'base'
// ride the type discriminator. value is the field map above, and is absent
// entirely when nothing is applied. hasDefault marks a defaulted filter, whose
// clear must write the explicit-clear form (filter[name]=) instead of
// deleting the parameter. schema carries a filter's own field nodes when it
// renders one (ADR-0051 D4a), e.g. the two date fields of a "published"
// filter.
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
    // The lazy options mode (ADR-0061 V5), the filter's half of the field's
    // ADR-0061 D1 flag: no option list rode the node, so the endpoint owns the
    // unsearched first page too. A POSITIVE flag, because Vue coerces an absent
    // boolean prop to false.
    lazyOptions?: boolean;
    // The applied value's own pair(s), server-resolved (ADR-0061 V5). A lazy
    // filter ships no option list, so this is the only thing that can name the
    // value a chip or an option row is showing — the filter's half of the field's
    // ADR-0031 D5 edit-value guarantee.
    selectedOptions?: TableFilterOption[];
    // A filter carrying its own schema (ADR-0051 D4a), one node per field.
    schema?: OrielNode[];
    value?: FilterFields;
}

// Whether a field map has at least one field actually holding something: a
// non-empty string, or a non-empty array. Shared by isFilterActive (the
// applied filter.value) and the mutators below (a pending fields draft that
// has not landed in props yet).
function fieldsAreActive(fields: FilterFields): boolean {
    return Object.values(fields).some((value) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" && value !== ""));
}

// Whether a filter's wire value reads as active (drives the trigger badge, the
// chips row, and the filtered empty state). The badge counts active filters,
// not active values (ADR-0030 D6).
export function isFilterActive(filter: TableFilterState): boolean {
    return fieldsAreActive(filter.value ?? {});
}

/**
 * A filter's applied field map, or {} when nothing is applied. Replaces
 * filterParamValue (ADR-0051 D1/D4a, BREAKING): the wire dialect is no longer
 * one string per filter, so there is no longer one string to hand back. A
 * caller seeding a pending-edit draft (the toolbar's popover, the chips row)
 * reads this map directly instead of re-parsing a joined string.
 */
export function filterFields(filter: TableFilterState): FilterFields {
    // A COPY, not the wire object itself. The one caller seeds a pending buffer
    // with this, and a buffer that aliases the props it was seeded from is a
    // footgun waiting for the first writer that mutates in place rather than
    // replacing.
    const fields: FilterFields = {};

    for (const [field, value] of Object.entries(filter.value ?? {})) {
        // A rule tree is copied at its top level like any other array. Its
        // members are not cloned deeper because nothing ever mutates one in
        // place: the rule builder hydrates a tree into its OWN draft objects and
        // publishes a freshly built array, so the wire nodes are only ever read.
        fields[field] = Array.isArray(value) ? ([...value] as FilterFieldValue) : value;
    }

    return fields;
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
    // The currently applied per-column search terms, keyed by column (ADR-0051
    // D1). resetFilters() needs every key that is currently in play so it can
    // clear each one; reading them off props mirrors how filters/search are
    // already read, rather than re-deriving the set by parsing the URL, which
    // would mean duplicating paramName()'s namespacing logic in reverse.
    columnSearches?: Record<string, string>;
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

    /**
     * dropPrefixes lets a caller drop a whole parameter subtree before writing
     * the params that replace it (ADR-0051 D1/D4a): a filter's fields no
     * longer live at one key, so switching a multiple select from two members
     * to one, or clearing a filter outright, has to remove every field key
     * that a previous state left behind, not just the ones the new state
     * still writes. Each prefix is matched by plain NAME prefix against the
     * already-namespaced wire key (the caller passes prefixes through
     * paramName() itself), which is safe against a name like "role" colliding
     * with "roleX" because every prefix this composable builds closes its own
     * bracket (`filter[role]`, never `filter[role`).
     *
     * A string[] param value writes one repeated bracketed entry per member
     * (the real array form ADR-0051 D1 replaces the retired comma-join with),
     * deleting any prior entries under that key first so a shrinking selection
     * cannot leave a stale trailing member.
     */
    function navigate(params: Record<string, string | string[] | null>, dropPrefixes: string[] = []): void {
        const url = new URL(window.location.href);

        if (dropPrefixes.length > 0) {
            for (const existingKey of new Set(url.searchParams.keys())) {
                if (dropPrefixes.some((prefix) => existingKey.startsWith(prefix))) {
                    url.searchParams.delete(existingKey);
                }
            }
        }

        for (const [logical, value] of Object.entries(params)) {
            const key = paramName(logical);

            if (value === null) {
                url.searchParams.delete(key);
            } else if (Array.isArray(value)) {
                url.searchParams.delete(key);

                for (const member of value) {
                    url.searchParams.append(key, member);
                }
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

    /**
     * The active grouping (ADR-0058 D4). One parameter carrying both the group
     * and its direction, in the dialect `sort` already speaks: a leading `-`
     * means descending. v5 spells the same state `status:desc`; the semantics are
     * identical, and one dialect per query string beats two.
     *
     * BACK TO PAGE 1, which v5 does NOT do. Its `CanGroupRecords` declares
     * `updatedTableGroupColumn()` while the property is `$tableGrouping`, so the
     * Livewire hook never fires and the reader keeps whatever page number they
     * were on while every row beneath them changes. Sort, search, filters and per
     * page all reset here, and grouping reshuffles the whole result set more than
     * any of them.
     *
     * An empty string rather than a null when the reader picks "no grouping": a
     * deleted parameter is indistinguishable from an absent one, and a table with
     * a defaultGroup() could then never be ungrouped.
     */
    function setGroup(key: string | undefined, direction: "asc" | "desc"): void {
        if (key === undefined) {
            navigate({ group: "", page: "1" });

            return;
        }

        navigate({ group: direction === "desc" ? `-${key}` : key, page: "1" });
    }

    function onPage(page: number): void {
        navigate({ page: String(page) });
    }

    /**
     * The reorder mode flag (ADR-0055 D5). It lives in the query string like
     * every other table parameter, so it namespaces through paramName() with no
     * second code path, it is shareable, and the back button leaves the mode.
     *
     * BACK TO PAGE 1 ON ENTRY, and NOT on exit. Entering the mode replaces the
     * reader's sort with the sequence order, so the rows on page 3 of the old
     * order are not the rows on page 3 of the new one and staying there would
     * land them somewhere arbitrary. Leaving restores the sort they had, so the
     * page they were on is the page they get back.
     */
    function setReordering(active: boolean): void {
        navigate(active ? { reordering: "1", page: "1" } : { reordering: null });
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

    // A staged filter: the field-keyed params it still writes, and the
    // subtree prefix to drop before writing them. Pure and per-filter (ADR-0051
    // D1/D4a): a multiple select's array field becomes the repeated-bracket
    // form navigate() knows how to write, every other field a plain string.
    // When nothing in the map is actually active, params holds the filter's
    // clear form instead, exactly as an inactive filter has always cleared;
    // either way the subtree drop still runs, so a narrowed multiple selection
    // or a fully cleared filter never leaves a stale field parameter behind.
    function stageFilter(name: string, fields: FilterFields): { params: Record<string, string | string[] | null>; dropPrefix: string } {
        const dropPrefix = paramName(`filter[${name}]`);

        if (!fieldsAreActive(fields)) {
            return { params: { [`filter[${name}]`]: clearedParam(name) }, dropPrefix };
        }

        const params: Record<string, string | string[] | null> = {};

        for (const [field, value] of Object.entries(fields)) {
            if (value === null) {
                continue;
            }

            // A scalar and a list of scalars keep the spelling ADR-0051 D1 gave
            // them, so no existing filter's URL changes shape. Anything deeper
            // (today, only the ADR-0054 rule tree) goes through the shared walk,
            // which indexes each member explicitly because a repeated bare
            // `rules[]` cannot say which member a nested key belongs to.
            if (typeof value === "string" || value.every((member) => typeof member === "string")) {
                params[`filter[${name}][${field}]${Array.isArray(value) ? "[]" : ""}`] = value as string | string[];

                continue;
            }

            Object.assign(params, flattenParams(`filter[${name}][${field}]`, value as FilterParamValue));
        }

        return { params, dropPrefix };
    }

    // A filter travels as the spatie bracket parameter filter[name], now
    // field-keyed underneath it (ADR-0051 D1/D4a): stageFilter's subtree drop
    // clears the filter's whole prior subtree before its fields are written.
    function setFilter(name: string, fields: FilterFields): void {
        const staged = stageFilter(name, fields);

        navigate({ ...staged.params, page: "1" }, [staged.dropPrefix]);
    }

    // The deferred-application batch (ADR-0030 D5): one navigation carrying
    // every pending filter's field map from the popover's Apply button, same
    // per-filter subtree-drop rules as setFilter (ADR-0051 D1/D4a).
    function applyFilters(pending: Record<string, FilterFields>): void {
        const staged = Object.entries(pending).map(([name, fields]) => stageFilter(name, fields));
        const params = staged.reduce<Record<string, string | string[] | null>>((merged, entry) => ({ ...merged, ...entry.params }), { page: "1" });

        navigate(params, staged.map((entry) => entry.dropPrefix));
    }

    // Clears the search, every filter, and every per-column search, returning
    // to page 1. Backs the no-results reset affordance (ADR-0012 D6): a
    // leftover column search would leave the table still empty after the
    // reader asked for everything back, so this is the one mutator that
    // reaches past filters into column_search too (ADR-0051).
    function resetFilters(): void {
        const staged = (props.filters ?? []).map((filter) => stageFilter(filter.name, {}));
        const filterParams = staged.reduce<Record<string, string | string[] | null>>((merged, entry) => ({ ...merged, ...entry.params }), {});
        const columnSearchParams = Object.fromEntries(
            Object.keys(props.columnSearches ?? {}).map((key) => [`column_search[${key}]`, null]),
        ) as Record<string, string | string[] | null>;

        navigate({ search: null, page: "1", ...filterParams, ...columnSearchParams }, staged.map((entry) => entry.dropPrefix));
    }

    // Clears every filter but leaves the search term AND every per-column
    // search in place, returning to page 1. Backs the active-filter chip
    // row's clear-all, which stays scoped to filters alone: the global search
    // keeps its own input (ADR-0012 amendment A2), and column search is a
    // distinct affordance clearFilters was never scoped to touch (ADR-0051).
    function clearFilters(): void {
        const staged = (props.filters ?? []).map((filter) => stageFilter(filter.name, {}));
        const filterParams = staged.reduce<Record<string, string | string[] | null>>((merged, entry) => ({ ...merged, ...entry.params }), {});

        navigate({ page: "1", ...filterParams }, staged.map((entry) => entry.dropPrefix));
    }

    // Per-column search terms share the single table-level debounce constant
    // the global search uses, but not a single debounced function: a debounce
    // closure remembers only its own last call, so one function shared across
    // column keys would let the most recent keystroke's key win and silently
    // drop the others typed in the same window. Each column key gets its own
    // debounced writer instead, memoized so a key debounces against its own
    // prior calls only.
    const columnSearchWriters = new Map<string, (term: string) => void>();

    function setColumnSearch(key: string, term: string): void {
        let writer = columnSearchWriters.get(key);

        if (writer === undefined) {
            writer = useDebounceFn((value: string): void => {
                navigate({ [`column_search[${key}]`]: value === "" ? null : value, page: "1" });
            }, SEARCH_DEBOUNCE_MS);

            columnSearchWriters.set(key, writer);
        }

        writer(term);
    }

    return {
        loading,
        isSorted,
        toggleSort,
        setSort,
        setGroup,
        onPage,
        onPerPage,
        setReordering,
        setSearch,
        setFilter,
        applyFilters,
        resetFilters,
        clearFilters,
        setColumnSearch,
    };
}
