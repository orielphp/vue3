<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { ChevronDown, ChevronsUpDown, ChevronUp } from "@lucide/vue";
import { computed, ref } from "vue";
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

interface TableColumn {
    key: string;
    label?: string;
    sortable?: boolean;
}

interface SortState {
    column: string;
    direction: "asc" | "desc";
}

interface TablePagination {
    page: number;
    perPage: number;
    total: number;
    lastPage: number;
    perPageOptions: number[];
}

type TableRowData = Record<string, unknown> & { _key: string };

// The wire props of the ADR-0011 table node. OrielNodeRenderer filters incoming
// wire props to exactly these, so an unknown prop never reaches the adapter.
const props = defineProps<{
    id?: string;
    columns?: TableColumn[];
    rows?: TableRowData[];
    sort?: SortState;
    pagination?: TablePagination;
    emptyStateHeading?: string;
    emptyStateDescription?: string;
}>();

// Loading is the in-flight moment of a URL-state reload; it drives the skeleton
// rows and aria-busy (ADR-0011 D7).
const loading = ref(false);

const columns = computed<TableColumn[]>(() => props.columns ?? []);
const displayRows = computed<TableRowData[]>(() => props.rows ?? []);
const skeletonRowCount = computed(() => Math.min(props.pagination?.perPage ?? 5, 5));

function isSorted(key: string): boolean {
    return props.sort?.column === key;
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

// State changes are Inertia-native and live in the URL query string as
// spatie/laravel-query-builder compatible parameters (ADR-0011 D1). The reload
// preserves component state and scroll, and toggles the loading flag.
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

// A sortable header cycles the sort between ascending and descending, starting
// at ascending on a new column, and resets to the first page.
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
</script>

<template>
    <div :aria-busy="loading || undefined">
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
                    <div class="flex flex-col items-center gap-1 text-center">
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
