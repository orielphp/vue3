<script setup lang="ts">
import { ChevronDown, ChevronsUpDown, ChevronUp } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Pagination,
    PaginationContent,
    PaginationEllipsis,
    PaginationFirst,
    PaginationItem,
    PaginationLast,
    PaginationNext,
    PaginationPrevious,
} from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { type TableSearchState, type TableSortState, useOrielTableState } from "../composables/orielTableState";

interface TableColumn {
    key: string;
    label?: string;
    sortable?: boolean;
    searchable?: boolean;
}

interface TablePagination {
    page: number;
    perPage: number;
    total: number;
    lastPage: number;
    perPageOptions: number[];
}

type TableRowData = Record<string, unknown> & { _key: string };

// The wire props of the table node (ADR-0011 plus the ADR-0012 search prop).
// OrielNodeRenderer filters incoming wire props to exactly these, so an unknown
// prop never reaches the adapter.
const props = defineProps<{
    id?: string;
    columns?: TableColumn[];
    rows?: TableRowData[];
    sort?: TableSortState;
    search?: TableSearchState;
    pagination?: TablePagination;
    emptyStateHeading?: string;
    emptyStateDescription?: string;
}>();

// All URL query state (sort, page, per page, search) and the universal page
// reset rule live in one composable (ADR-0012 D7).
const { loading, isSorted, toggleSort, onPage, onPerPage, setSearch, resetFilters } = useOrielTableState(props);

const columns = computed<TableColumn[]>(() => props.columns ?? []);
const displayRows = computed<TableRowData[]>(() => props.rows ?? []);
const skeletonRowCount = computed(() => Math.min(props.pagination?.perPage ?? 5, 5));

// A no-results state is distinct from the true empty state (ADR-0012 D6): it
// appears when a search is active but matched nothing, and it offers a reset.
const isFiltered = computed(() => (props.search?.value ?? "") !== "");

// The search box is seeded from the server-rendered value and resynced when the
// server returns a new one; user input navigates through the debounced setter.
const searchTerm = ref(props.search?.value ?? "");
watch(
    () => props.search?.value,
    (value) => {
        searchTerm.value = value ?? "";
    },
);

function onSearchInput(value: string | number): void {
    searchTerm.value = String(value);
    setSearch(String(value));
}

function ariaSort(key: string): "ascending" | "descending" | "none" {
    if (!isSorted(key)) {
        return "none";
    }

    return props.sort?.direction === "asc" ? "ascending" : "descending";
}

// A cell renders the string form of its declared value; a missing value renders
// blank, which is the ADR-0002 tolerance applied to a column key a row lacks.
function cell(row: TableRowData, key: string): string {
    const value = row[key];

    return value === null || value === undefined ? "" : String(value);
}
</script>

<template>
    <div :aria-busy="loading || undefined">
        <div v-if="search?.enabled" data-slot="table-search" class="pb-4">
            <Input
                :model-value="searchTerm"
                type="search"
                placeholder="Search"
                aria-label="Search"
                class="max-w-xs"
                @update:model-value="onSearchInput"
            />
        </div>

        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead v-for="column in columns" :key="column.key" :aria-sort="ariaSort(column.key)">
                        <button
                            v-if="column.sortable"
                            type="button"
                            class="-ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted"
                            @click="toggleSort(column.key)"
                        >
                            {{ column.label ?? column.key }}
                            <ChevronUp v-if="isSorted(column.key) && sort?.direction === 'asc'" class="size-4" />
                            <ChevronDown v-else-if="isSorted(column.key)" class="size-4" />
                            <ChevronsUpDown v-else class="size-4 text-muted-foreground" />
                        </button>
                        <span v-else>{{ column.label ?? column.key }}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                <template v-if="loading">
                    <TableRow v-for="n in skeletonRowCount" :key="`skeleton-${n}`">
                        <TableCell v-for="column in columns" :key="column.key">
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                    </TableRow>
                </template>
                <TableEmpty v-else-if="displayRows.length === 0" :colspan="columns.length">
                    <div v-if="isFiltered" class="flex flex-col items-center gap-2 text-center">
                        <p class="font-medium">No records match</p>
                        <p class="text-sm text-muted-foreground">
                            No records match your search. Try clearing it to see every record.
                        </p>
                        <Button data-slot="table-reset-filters" variant="outline" size="sm" @click="resetFilters">
                            Reset
                        </Button>
                    </div>
                    <div v-else class="flex flex-col items-center gap-1 text-center">
                        <p class="font-medium">{{ emptyStateHeading ?? "No records" }}</p>
                        <p v-if="emptyStateDescription" class="text-sm text-muted-foreground">
                            {{ emptyStateDescription }}
                        </p>
                    </div>
                </TableEmpty>
                <template v-else>
                    <TableRow v-for="row in displayRows" :key="row._key">
                        <TableCell v-for="column in columns" :key="column.key">
                            {{ cell(row, column.key) }}
                        </TableCell>
                    </TableRow>
                </template>
            </TableBody>
        </Table>

        <div v-if="pagination && pagination.total > 0" class="flex flex-wrap items-center justify-between gap-4 py-4">
            <div class="flex items-center gap-2 text-sm text-muted-foreground">
                <span>Rows per page</span>
                <Select :model-value="String(pagination.perPage)" @update:model-value="onPerPage">
                    <SelectTrigger class="w-20" aria-label="Rows per page">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem v-for="option in pagination.perPageOptions" :key="option" :value="String(option)">
                            {{ option }}
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <Pagination
                :page="pagination.page"
                :total="pagination.total"
                :items-per-page="pagination.perPage"
                @update:page="onPage"
            >
                <PaginationContent v-slot="{ items }">
                    <PaginationFirst />
                    <PaginationPrevious />
                    <template v-for="(item, index) in items" :key="index">
                        <PaginationItem
                            v-if="item.type === 'page'"
                            :value="item.value"
                            :is-active="item.value === pagination.page"
                        >
                            {{ item.value }}
                        </PaginationItem>
                        <PaginationEllipsis v-else :index="index" />
                    </template>
                    <PaginationNext />
                    <PaginationLast />
                </PaginationContent>
            </Pagination>
        </div>
    </div>
</template>
