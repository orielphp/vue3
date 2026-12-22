import { router } from "@inertiajs/vue3";
import { useDebounceFn } from "@vueuse/core";
import { hasInjectionContext, inject, onScopeDispose, ref, watch } from "vue";
import { orielTableSelectKey } from "./orielTableSelect";
import { type FilterParamValue, flattenParams } from "@/lib/filterParams";
import { countWireRules, type WireNode } from "@/lib/ruleTree";
import type { OrielNode } from "@/protocol";
import { orielLoadedHeaders, useOrielDeferredRegistry } from "./orielDeferred";
import { orielEnvelopePropKey, orielRegionNameKey, orielRegionPropPath } from "./orielPage";
import { supersedeOrielPolls } from "./orielPoll";

/**
 * Where a row's actions sit relative to its cells. Four cases where v5 has five: v5's
 * `after-cells` equals `after-columns` unless its checkbox moves to the trailing edge, and Oriel's
 * selection cell is always leading, so the core refuses that case by name.
 *
 * `after-content` belongs to columns-layout mode and the other three to the classic table; the
 * core refuses a case its mode cannot honour.
 */
export type RecordActionsPosition = "before-cells" | "before-columns" | "after-columns" | "after-content";

export interface TableSortState {
    column: string;
    direction: "asc" | "desc";
}

/**
 * The active grouping. Shaped like the sort state, and carrying the collapse flags because only
 * one group is ever active.
 */
export interface TableGroupState {
    key: string;
    direction?: "asc" | "desc";
    collapsible?: true;
    collapsedByDefault?: true;
}

/** One summarizer's rendered output inside a summary cell. */
export interface TableSummaryEntry {
    label?: string;
    value: string;
    /** The summarizer's base `extraAttributes()`, bound on its element. */
    extraAttributes?: Record<string, unknown>;
}

/** One summary row: its heading and the values keyed by column. */
export interface TableSummaryRow {
    heading: string;
    values: Record<string, string | TableSummaryEntry[]>;
}

/** One contiguous run of records on this page, sharing a group key. */
export interface TableGroupDescriptor {
    key: string;
    title: string;
    count: number;
    description?: string;
    /** The run carried over from the previous page. */
    continued?: true;
    /** The group's summary row, present only where the group ends. */
    summary?: TableSummaryRow;
    /**
     * Every selectable key the group holds across every page, so its checkbox selects the whole
     * group. Absent where the checkbox stays on the page: `selectCurrentPageOnly()`, or a
     * records() table, whose single page already holds each group whole.
     */
    keys?: string[];
}

export interface TableGroupOption {
    value: string;
    label: string;
}

/**
 * One saved view on the wire. It carries no stored parameters: a view is applied as `?view=<key>`
 * and the server expands it, so the client never gets a parameter string to navigate on.
 */
export interface SavedViewItem {
    key: string;
    label: string;
    shared?: true;
    default?: true;
    /** Drawn as a link in the shortcut bar above the content. */
    shortcut?: true;
    /**
     * The server's verdict that this reader may not delete the view, so no delete control is
     * drawn.
     */
    undeletable?: true;
    /**
     * The view's column payload, present only on a view that opted in. `{}` means "reset to the
     * declared layout", which is why it is an object.
     */
    columns?: { order?: string[]; hidden?: string[] };
}

/** An app-owned endpoint, the shipped `{url, method}` pair. */
export interface SavedViewEndpoint {
    url: string;
    method?: string;
}

/**
 * The table's saved-views block. `active`, `modified` and `unresolved` are the server's answers,
 * since only it knows which families a view contributed and which survived re-resolution.
 */
export interface TableSavedViews {
    items?: SavedViewItem[];
    save?: SavedViewEndpoint;
    delete?: SavedViewEndpoint;
    active?: string;
    modified?: true;
    /** The stored families that no longer resolve, as family KEYS so a test can
     * assert them and a translation can name them. */
    unresolved?: string[];
    /** A `view` parameter naming a view that no longer exists at all. */
    unknown?: string;
}

/** A list tab's badge (ADR-0157): drawn as sent, or answered later at `tabBadgesUrl`. */
export interface TableTabBadge {
    label: string;
    color?: string;
    icon?: string;
    iconPosition?: "after";
    tooltip?: string;
}

/** One list tab. `key` is the `tab` parameter's value; the empty string is the unscoped tab. */
export interface TableTab {
    key: string;
    label: string;
    icon?: string;
    iconPosition?: "after";
    badge?: TableTabBadge;
    badgeLazy?: true;
    active?: true;
}

export interface TableSearchState {
    enabled: boolean;
    value?: string;
    /**
     * The author's wait in milliseconds before a keystroke navigates; absent means the default
     * below. v5 spells it as a Livewire debounce string, and this is a number because the timer
     * lives here.
     */
    debounce?: number;
    /** Commit the term on blur rather than as it is typed. */
    onBlur?: boolean;
}

export interface TableFilterOption {
    value: string;
    label: string;
}

// A filter's field, keyed under its v5 field name: a string for a scalar field, a string array for
// a multiple select's `values`, null when empty, or a rule tree for a query builder. The tree is
// its own member rather than `unknown`, so every reader's branches stay type-checked.
export type FilterFieldValue = string | string[] | null | WireNode[];

// The field map of a filter's wire `value`: one entry per Filament field
// name, e.g. { isActive: '1' }, { value: '0' }, { values: ['admin', 'member'] },
// or { from: '2026-02-01', to: '2026-02-14' } for a filter with its own schema.
export type FilterFields = Record<string, FilterFieldValue>;

// A filter's wire object. The select is the untyped default; 'ternary' and 'base' ride the type
// discriminator. `value` is the field map above, absent when nothing is applied. `hasDefault`
// marks a defaulted filter, whose clear writes the explicit-clear form (filter[name]=) instead of
// deleting the parameter. `schema` carries a filter's own field nodes when it renders one.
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
    // The popover combobox: searchable filters options client-side, optionsUrl serves typed
    // queries from the endpoint.
    searchable?: boolean;
    optionsUrl?: string;
    // Lazy options: no option list rode the node, so the endpoint owns the unsearched first page
    // too. Positive because Vue coerces an absent boolean prop to false.
    lazyOptions?: boolean;
    // The applied value's own pairs, server-resolved. A lazy filter ships no option list, so only
    // these can name the value a chip or option row shows.
    selectedOptions?: TableFilterOption[];
    // A filter carrying its own schema, one node per field.
    schema?: OrielNode[];
    // The filter's cell in the filters form grid, sent only when it differs from the type's
    // default (one cell, or the whole row for a query builder).
    columnSpan?: unknown;
    columnStart?: unknown;
    // One of the table's region slot names: the filter is drawn there instead of in the layout.
    placement?: string;
    value?: FilterFields;
    indicators?: TableFilterIndicator[];
}

/** One chip, as in v5: a string key absent means its default. */
export interface TableFilterIndicator {
    label: string;
    color?: string;
    removable?: false;
    // The one field removing the chip clears; a query builder's rule index.
    removeField?: string;
}

/**
 * The filter's contribution to the trigger's badge, v5's `getActiveCount()`: a select or ternary
 * counts once, a query builder once per rule, and any other filter once per chip, so a schema
 * filter with no chip counts nothing.
 */
export function filterActiveCount(filter: TableFilterState): number {
    if (filter.type === "query-builder") {
        return countWireRules(filter.value?.rules);
    }

    if (filter.type === undefined || filter.type === "ternary") {
        return isFilterActive(filter) ? 1 : 0;
    }

    return filter.indicators?.length ?? 0;
}

// Whether a field map has at least one field actually holding something: a
// non-empty string, or a non-empty array. Shared by isFilterActive (the
// applied filter.value) and the mutators below (a pending fields draft that
// has not landed in props yet).
function fieldsAreActive(fields: FilterFields): boolean {
    return Object.values(fields).some((value) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" && value !== ""));
}

// Whether a filter's wire value reads as applied (drives the filtered empty state and the form's
// reset). The badge counts filterActiveCount() instead, and the chips are the server's.
export function isFilterActive(filter: TableFilterState): boolean {
    return fieldsAreActive(filter.value ?? {});
}

/**
 * A filter's applied field map, or {} when nothing is applied. A caller seeding a pending-edit
 * draft reads this map directly.
 */
export function filterFields(filter: TableFilterState): FilterFields {
    // A copy, so a pending buffer seeded from it never aliases the props.
    const fields: FilterFields = {};

    for (const [field, value] of Object.entries(filter.value ?? {})) {
        // A rule tree is copied at its top level only: the rule builder hydrates it into its own
        // draft objects and publishes a new array, so wire nodes are never mutated.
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
    // Explicit override for a hand-wired mount outside OrielPage; when unset, the injected
    // envelope prop name is used.
    envelopePropName?: string;
    // The table's query string identity. When present, every parameter this composable writes
    // nests under it, so a second table on the page cannot collide; when absent, bare keys are
    // written.
    queryStringIdentifier?: string;
    // The table's id. Its own state visits carry it, so a session-remembering server can tell a
    // reader clearing state from an arrival.
    id?: string;
    // Set when the server restored remembered state inside this response, the only case where the
    // address lacks what the table drew. Full query keys, as a query string spells them.
    restoredQuery?: Record<string, string>;
    // The applied per-column search terms. resetFilters() clears every key in play, and reading
    // them off props avoids reversing paramName()'s namespacing on the URL.
    columnSearches?: Record<string, string>;
    savedViews?: TableSavedViews;
}

// Typing debounce before the search navigates. searchDebounce() overrides it per table; the
// default stays 400 rather than v5's 500 so existing tables keep their timing.
const SEARCH_DEBOUNCE_MS = 400;

/** Whether `prefix` owns the query key: its own name, or a key under its bracket. */
function ownsKey(prefix: string, key: string): boolean {
    return key === prefix || key.startsWith(`${prefix}[`);
}

/**
 * The single home of a table's URL query state. Every mutation routes through navigate(), and the
 * page reset rule lives here: a change to search, sort or page size returns to page 1, while
 * paging sets the page explicitly. Internal to the renderer.
 */
export function useOrielTableState(props: TableStateProps) {
    // The in-flight moment of a URL-state reload; drives the skeleton rows and aria-busy.
    const loading = ref(false);

    // Resolved once: an explicit override wins, otherwise the envelope prop name OrielPage
    // provides. hasInjectionContext() guards inject() because a few unit tests call this outside a
    // component, where the visit falls back to unscoped.
    const propName = props.envelopePropName ?? (hasInjectionContext() ? inject(orielEnvelopePropKey, undefined) : undefined);

    // The enclosing region's name, if this table sits in one, guarded the same way. An explicit
    // envelopePropName wins over a region: it is the documented escape hatch for a hand-wired
    // mount.
    const regionName = props.envelopePropName === undefined && hasInjectionContext()
        ? inject(orielRegionNameKey, undefined)
        : undefined;

    // The page's deferred-loading memory, absent outside OrielPage.
    const deferred = useOrielDeferredRegistry();

    // A ModalTableSelect's table keeps its own parameters on the field and never writes the
    // address bar.
    const tableSelect = hasInjectionContext() ? inject(orielTableSelectKey, null) : null;

    /**
     * What this table's state visit fetches: inside a region, just that region's prop, so no
     * other region is touched; inside an OrielPage with no region, the envelope; otherwise an
     * unscoped full reload.
     */
    function scopedProps(): string[] | undefined {
        if (regionName !== undefined) {
            return [orielRegionPropPath(regionName)];
        }

        return propName !== undefined ? [propName] : undefined;
    }

    /**
     * The wire name of a logical parameter, the one place the identity is applied. An unnamespaced
     * table returns the key untouched. A namespaced one nests it: `sort` becomes `tasks[sort]`,
     * and `filter[status]` becomes `tasks[filter][status]` rather than the unparseable
     * `tasks[filter[status]]`.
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

    // The address bar says what the reader is looking at, and every visit below is built from it.
    // A restore inside a region or relation manager fetch could not redirect, so the address is
    // made true here, in place: no request, no new history entry.
    watch(
        () => props.restoredQuery,
        (restored) => {
            if (restored === undefined || Object.keys(restored).length === 0 || tableSelect !== null) {
                return;
            }

            const url = new URL(window.location.href);

            for (const [key, value] of Object.entries(restored)) {
                url.searchParams.set(key, value);
            }

            router.replace({ url: url.pathname + url.search, preserveState: true, preserveScroll: true });
        },
        { immediate: true },
    );

    /**
     * dropPrefixes drops whole parameter subtrees before their replacements are written: a
     * filter's fields live at several keys, so narrowing or clearing a filter must remove every
     * key a previous state left. A prefix owns the key of its own name and the keys under its
     * bracket (`filter[role]` owns `filter[role][values][]`; `tab` owns `tab`, never `tableAction`).
     *
     * A string[] value writes one repeated bracketed entry per member, deleting prior entries
     * under the key first so a shrinking selection leaves no stale member.
     */
    function navigate(params: Record<string, string | string[] | null>, dropPrefixes: string[] = []): void {
        const url = new URL(window.location.href);
        const own = `${props.queryStringIdentifier ?? ""}[`;

        // Until the table has visited, the address bar's own parameters are what the server drew
        // it with; after, the field's, which replace them rather than repeat them.
        if (tableSelect !== null && tableSelect.visits.params.length > 0) {
            for (const key of [...url.searchParams.keys()].filter((name) => name.startsWith(own))) {
                url.searchParams.delete(key);
            }

            for (const [key, value] of tableSelect.visits.params) {
                url.searchParams.append(key, value);
            }
        }

        if (dropPrefixes.length > 0) {
            for (const existingKey of new Set(url.searchParams.keys())) {
                if (dropPrefixes.some((prefix) => ownsKey(prefix, existingKey))) {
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

        if (tableSelect !== null) {
            tableSelect.visits.params = [...url.searchParams].filter(([key]) => key.startsWith(own));

            if (tableSelect.load !== undefined) {
                loading.value = true;
                void tableSelect.load().finally(() => {
                    loading.value = false;
                });

                return;
            }

            tableSelect.visits.inFlight = true;
        }

        const only = scopedProps();

        // A state visit names what is loaded in its scope, so nothing loaded is withheld again and
        // a sort pressed before a deferred table arrives fills it. It also supersedes that table's
        // follow-up, whose older response would otherwise land after this one.
        deferred?.supersede(only);

        // A poll ticking in this region is superseded the same way.
        const releasePolls = supersedeOrielPolls(only);

        const headers = {
            ...orielLoadedHeaders(deferred).headers,
            ...(props.id !== undefined ? { "X-Oriel-Table": props.id } : {}),
        };

        router.get(url.pathname + url.search, {}, {
            ...(only !== undefined ? { only } : {}),
            ...(Object.keys(headers).length > 0 ? { headers } : {}),
            preserveState: true,
            preserveScroll: true,
            ...(tableSelect !== null ? { preserveUrl: true, replace: true } : {}),
            // Laravel's `errors` bag is shared through Inertia::always(), so it rides this partial
            // too, resolved from a session whose flashed bag the failing submit already consumed.
            // Without this the empty bag overwrites the live errors, and sorting a table clears
            // the validation messages on a form beside it.
            preserveErrors: true,
            onStart: () => {
                loading.value = true;
            },
            onFinish: () => {
                loading.value = false;
                releasePolls();

                if (tableSelect !== null) {
                    tableSelect.visits.inFlight = false;
                }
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
     * Sets column and direction outright rather than cycling as a header click does, for the
     * columns-layout sort control. An undefined column clears to the table's default order. Same
     * parameter and page reset: a second way to write the one sort state.
     */
    function setSort(key: string | undefined, direction: "asc" | "desc"): void {
        if (key === undefined) {
            navigate({ sort: null, page: "1" });

            return;
        }

        navigate({ sort: direction === "desc" ? `-${key}` : key, page: "1" });
    }

    /**
     * The active grouping: one parameter carrying group and direction in `sort`'s dialect, where a
     * leading `-` means descending (v5 spells it `status:desc`).
     *
     * Back to page 1, which v5 does not do: its `updatedTableGroupColumn()` hook never fires
     * because the property is `$tableGrouping`, so the reader keeps a page number while every row
     * changes. An empty string rather than null for "no grouping", because a deleted parameter
     * reads as absent and a table with a defaultGroup() could never be ungrouped.
     */
    function setGroup(key: string | undefined, direction: "asc" | "desc"): void {
        if (key === undefined) {
            navigate({ group: "", page: "1" });

            return;
        }

        navigate({ group: direction === "desc" ? `-${key}` : key, page: "1" });
    }

    /**
     * The parameter families this table owns. Applying a view drops all of them before naming it,
     * so apply means the view rather than a merge. Anything else on the URL survives because
     * navigate() patches the live URL: another table's namespace and the playground's `?as=` are
     * untouched by construction.
     */
    const OWNED_PARAMETERS = ["sort", "group", "search", "column_search", "filter", "per_page", "tab", "page", "reordering", "view"] as const;

    /**
     * Applies a saved view: drop this table's state, then name the view. The stored parameters are
     * not written: the server expands `?view=<key>`, so the URL stays short, a link tracks later
     * edits to the view, and no stored parameter string reaches the client.
     */
    function applyView(key: string): void {
        navigate({ view: key }, OWNED_PARAMETERS.map(paramName));
    }

    /** The address applyView() visits, for a link a reader can also open in a new tab. */
    function viewHref(key: string): string {
        const url = new URL(window.location.href);
        const owned = OWNED_PARAMETERS.map(paramName);

        for (const existingKey of new Set(url.searchParams.keys())) {
            if (owned.some((prefix) => ownsKey(prefix, existingKey))) {
                url.searchParams.delete(existingKey);
            }
        }

        url.searchParams.set(paramName("view"), key);

        return url.pathname + url.search;
    }

    /**
     * Leaves the applied view for the table's declared state. Drops the whole owned set, not only
     * `view`, because clearing a view means the plain table.
     */
    function clearView(): void {
        navigate({}, OWNED_PARAMETERS.map(paramName));
    }

    /**
     * The list tab, written even when empty (`tab=`) so the unscoped tab stays reachable when the
     * default is another; the page is dropped, v5's resetPage().
     */
    function selectTab(key: string): void {
        navigate({ tab: key, page: null });
    }

    /** The address selectTab() visits, for a link a reader can also open in a new tab. */
    function tabHref(key: string): string {
        const url = new URL(window.location.href);

        url.searchParams.set(paramName("tab"), key);
        url.searchParams.delete(paramName("page"));

        return url.pathname + url.search;
    }

    // A number on the numbered and simple pagers; on a cursor table, the opaque token on the same
    // key.
    function onPage(page: number | string): void {
        navigate({ page: String(page) });
    }

    /**
     * The reorder mode flag, in the query string like every table parameter, so it namespaces
     * through paramName(), is shareable, and the back button leaves the mode.
     *
     * Back to page 1 on entry, not on exit: entering replaces the sort with the sequence order, so
     * the old page number means other rows; leaving restores the sort, so the page stays valid.
     */
    function setReordering(active: boolean): void {
        navigate(active ? { reordering: "1", page: "1" } : { reordering: null });
    }

    function onPerPage(value: unknown): void {
        navigate({ per_page: String(value), page: "1" });
    }

    // A getter, so a partial reload that changes the prop changes the timer.
    const searchDebounceMs = (): number => {
        const declared = props.search?.debounce;

        return typeof declared === "number" && declared >= 0 ? declared : SEARCH_DEBOUNCE_MS;
    };

    // searchOnBlur() commits on blur, so the debounce is skipped entirely: a zero-wait debounce
    // would still navigate on every keystroke.
    const searchesOnBlur = (): boolean => props.search?.onBlur === true;

    const debouncedSearch = useDebounceFn((term: string): void => {
        navigate({ search: term === "" ? null : term, page: "1" });
    }, searchDebounceMs);

    function setSearch(term: string): void {
        if (searchesOnBlur()) {
            return;
        }

        void debouncedSearch(term);
    }

    /** The blur commit: immediate, and a no-op unless the table asked for it. */
    function commitSearch(term: string): void {
        if (!searchesOnBlur()) {
            return;
        }

        navigate({ search: term === "" ? null : term, page: "1" });
    }

    // The URL form that clears a filter. A defaulted filter writes the explicit-clear form
    // (filter[name]=) so the server can tell "cleared" from "apply the default"; any other filter
    // deletes the parameter.
    function clearedParam(name: string): string | null {
        const filter = (props.filters ?? []).find((candidate) => candidate.name === name);

        return filter?.hasDefault ? "" : null;
    }

    // A staged filter: the field-keyed params it writes and the subtree prefix to drop first. A
    // multiple select's array field becomes the repeated-bracket form, every other field a plain
    // string. With nothing active, params holds the clear form; the subtree drop runs either way,
    // so no stale field parameter survives.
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

            // A scalar or a list of scalars keeps its plain spelling. Anything deeper (a rule
            // tree) goes through the shared walk, which indexes each member because a repeated
            // bare `rules[]` cannot say which member a nested key belongs to.
            if (typeof value === "string" || value.every((member) => typeof member === "string")) {
                params[`filter[${name}][${field}]${Array.isArray(value) ? "[]" : ""}`] = value as string | string[];

                continue;
            }

            Object.assign(params, flattenParams(`filter[${name}][${field}]`, value as FilterParamValue));
        }

        return { params, dropPrefix };
    }

    // A filter travels as the bracket parameter filter[name], field-keyed underneath;
    // stageFilter's subtree drop clears its prior subtree first.
    function setFilter(name: string, fields: FilterFields): void {
        const staged = stageFilter(name, fields);

        navigate({ ...staged.params, page: "1" }, [staged.dropPrefix]);
    }

    // The deferred-application batch: one navigation carrying every pending filter's field map
    // from the popover's Apply button.
    function applyFilters(pending: Record<string, FilterFields>): void {
        const staged = Object.entries(pending).map(([name, fields]) => stageFilter(name, fields));
        const params = staged.reduce<Record<string, string | string[] | null>>((merged, entry) => ({ ...merged, ...entry.params }), { page: "1" });

        navigate(params, staged.map((entry) => entry.dropPrefix));
    }

    // Clears the search, every filter and every per-column search, returning to page 1. Backs the
    // no-results reset, where a leftover column search would leave the table empty after the
    // reader asked for everything back.
    function resetFilters(): void {
        const staged = (props.filters ?? []).map((filter) => stageFilter(filter.name, {}));
        const filterParams = staged.reduce<Record<string, string | string[] | null>>((merged, entry) => ({ ...merged, ...entry.params }), {});
        const columnSearchParams = Object.fromEntries(
            Object.keys(props.columnSearches ?? {}).map((key) => [`column_search[${key}]`, null]),
        ) as Record<string, string | string[] | null>;

        navigate({ search: null, page: "1", ...filterParams, ...columnSearchParams }, staged.map((entry) => entry.dropPrefix));
    }

    // Clears every filter but keeps the search term and the per-column searches, returning to page
    // 1. Backs the chip row's clear-all, which is scoped to filters: the search inputs are their
    // own affordances.
    function clearFilters(): void {
        // v5's remove-all skips a filter holding a chip the reader may not remove.
        const staged = (props.filters ?? [])
            .filter((filter) => (filter.indicators ?? []).every((indicator) => indicator.removable !== false))
            .map((filter) => stageFilter(filter.name, {}));
        const filterParams = staged.reduce<Record<string, string | string[] | null>>((merged, entry) => ({ ...merged, ...entry.params }), {});

        navigate({ page: "1", ...filterParams }, staged.map((entry) => entry.dropPrefix));
    }

    // Per-column searches share the debounce constant but not one debounced function: a debounce
    // closure remembers only its last call, so a shared one would let the latest key win and drop
    // the others typed in the window. Each key gets its own memoized writer.
    const columnSearchWriters = new Map<string, ReturnType<typeof useDebounceFn<(term: string) => void>>>();

    // A term typed inside the debounce is not sent once the table has gone with its page. Silent
    // outside a scope, where the state is called bare.
    onScopeDispose(() => {
        debouncedSearch.cancel();
        columnSearchWriters.forEach((writer) => writer.cancel());
    }, true);

    function setColumnSearch(key: string, term: string): void {
        let writer = columnSearchWriters.get(key);

        if (writer === undefined) {
            writer = useDebounceFn((value: string): void => {
                navigate({ [`column_search[${key}]`]: value === "" ? null : value, page: "1" });
            }, searchDebounceMs);

            columnSearchWriters.set(key, writer);
        }

        void writer(term);
    }

    return {
        // Exported so the poll addresses the same region as the state visit; a second injection
        // could disagree once an envelopePropName override is present.
        regionName,
        scopedProps,
        loading,
        commitSearch,
        searchesOnBlur,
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
        applyView,
        viewHref,
        clearView,
        selectTab,
        tabHref,
    };
}
