import { router } from "@inertiajs/vue3";
import { useDebounceFn } from "@vueuse/core";
import { ref } from "vue";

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

export interface TableFilterState {
    name: string;
    label: string;
    options: TableFilterOption[];
    value?: string;
}

// The reactive table props the state machine reads. It is deliberately narrow:
// the composable owns URL query state (sort, page, per page, search, filters)
// and nothing about presentation.
interface TableStateProps {
    sort?: TableSortState;
    search?: TableSearchState;
    filters?: TableFilterState[];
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

    function navigate(params: Record<string, string | null>): void {
        const url = new URL(window.location.href);

        for (const [key, value] of Object.entries(params)) {
            if (value === null) {
                url.searchParams.delete(key);
            } else {
                url.searchParams.set(key, value);
            }
        }

        router.get(url.pathname + url.search, {}, {
            preserveState: true,
            preserveScroll: true,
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

    function onPage(page: number): void {
        navigate({ page: String(page) });
    }

    function onPerPage(value: unknown): void {
        navigate({ per_page: String(value), page: "1" });
    }

    const setSearch = useDebounceFn((term: string): void => {
        navigate({ search: term === "" ? null : term, page: "1" });
    }, SEARCH_DEBOUNCE_MS);

    // A filter travels as the spatie bracket parameter filter[name]=value; an
    // empty selection removes it.
    function setFilter(name: string, value: string | null): void {
        navigate({ [`filter[${name}]`]: value === null || value === "" ? null : value, page: "1" });
    }

    // Clears the search and every filter, returning to page 1. Backs the
    // no-results reset affordance (ADR-0012 D6).
    function resetFilters(): void {
        const params: Record<string, string | null> = { search: null, page: "1" };

        for (const filter of props.filters ?? []) {
            params[`filter[${filter.name}]`] = null;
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
            params[`filter[${filter.name}]`] = null;
        }

        navigate(params);
    }

    return { loading, isSorted, toggleSort, onPage, onPerPage, setSearch, setFilter, resetFilters, clearFilters };
}
