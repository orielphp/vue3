<script setup lang="ts">
import { ChevronDown, ChevronsUpDown, ChevronUp } from "@lucide/vue";
import { computed } from "vue";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
    type TableFilterState,
    type TableSearchState,
    type TableSortState,
    useOrielTableState,
} from "../composables/orielTableState";
import type { RowActionNode } from "../lib/rowActions";
import type { TableTranslations } from "../lib/tableTranslations";
import OrielTableFilterChips from "./table/OrielTableFilterChips.vue";
import OrielTablePagination from "./table/OrielTablePagination.vue";
import OrielTableRowActionsCell from "./table/OrielTableRowActionsCell.vue";
import OrielTableToolbar from "./table/OrielTableToolbar.vue";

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

// The wire props of the table node (ADR-0011, the ADR-0012 search prop, and the
// ADR-0014 translations bag). OrielNodeRenderer filters incoming wire props to
// exactly these, so an unknown prop never reaches the adapter.
const props = defineProps<{
    id?: string;
    columns?: TableColumn[];
    rows?: TableRowData[];
    sort?: TableSortState;
    search?: TableSearchState;
    filters?: TableFilterState[];
    recordActions?: RowActionNode[];
    pagination?: TablePagination;
    emptyStateHeading?: string;
    emptyStateDescription?: string;
    translations?: TableTranslations;
}>();

// All URL query state (sort, page, per page, search, filters) and the universal
// page reset rule live in one composable (ADR-0012 D7). clearFilters clears the
// filters alone for the chip row; resetFilters clears search and filters for the
// filtered empty state. A single instance owns the state; its handlers are
// threaded into the toolbar, chip row, and pagination child regions.
const { loading, isSorted, toggleSort, onPage, onPerPage, setSearch, setFilter, resetFilters, clearFilters } =
    useOrielTableState(props);

// A node owned string with its English tolerance fallback (ADR-0014).
function tr(key: keyof TableTranslations, fallback: string): string {
    return props.translations?.[key] ?? fallback;
}

const columns = computed<TableColumn[]>(() => props.columns ?? []);
const displayRows = computed<TableRowData[]>(() => props.rows ?? []);
const skeletonRowCount = computed(() => Math.min(props.pagination?.perPage ?? 5, 5));

const recordActions = computed<RowActionNode[]>(() => props.recordActions ?? []);
const hasRecordActions = computed(() => recordActions.value.length > 0);
// The row-action column widens the header, skeleton, and empty-state spans.
const columnSpan = computed(() => columns.value.length + (hasRecordActions.value ? 1 : 0));

const filters = computed<TableFilterState[]>(() => props.filters ?? []);
const activeFilterCount = computed(() => filters.value.filter((filter) => (filter.value ?? "") !== "").length);

// A no-results state is distinct from the true empty state (ADR-0012 D6): it
// appears when a search or a filter is active but matched nothing, and it offers
// a reset.
const isFiltered = computed(() => (props.search?.value ?? "") !== "" || activeFilterCount.value > 0);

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
        <OrielTableToolbar
            v-if="search?.enabled || filters.length > 0"
            :search="search"
            :filters="filters"
            :active-filter-count="activeFilterCount"
            :set-search="setSearch"
            :set-filter="setFilter"
            :reset-filters="resetFilters"
            :tr="tr"
        />

        <OrielTableFilterChips
            :filters="filters"
            :set-filter="setFilter"
            :clear-filters="clearFilters"
            :tr="tr"
        />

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
                    <TableHead v-if="hasRecordActions" class="text-right">
                        <span class="sr-only">{{ tr('actions', 'Actions') }}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                <template v-if="loading">
                    <TableRow v-for="n in skeletonRowCount" :key="`skeleton-${n}`">
                        <TableCell v-for="column in columns" :key="column.key">
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                        <TableCell v-if="hasRecordActions">
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                    </TableRow>
                </template>
                <TableEmpty v-else-if="displayRows.length === 0" :colspan="columnSpan">
                    <div v-if="isFiltered" class="flex flex-col items-center gap-2 text-center">
                        <p class="font-medium">{{ tr('filteredEmptyHeading', 'No records match') }}</p>
                        <p class="text-sm text-muted-foreground">
                            {{ tr('filteredEmptyDescription', 'No records match your search or filters. Reset them to see every record.') }}
                        </p>
                        <Button data-slot="table-reset-filters" variant="outline" size="sm" @click="resetFilters">
                            {{ tr('filteredEmptyReset', 'Reset') }}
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
                        <OrielTableRowActionsCell
                            v-if="hasRecordActions"
                            :actions="recordActions"
                            :row-key="row._key"
                        />
                    </TableRow>
                </template>
            </TableBody>
        </Table>

        <OrielTablePagination
            v-if="pagination && pagination.total > 0"
            :pagination="pagination"
            :on-page="onPage"
            :on-per-page="onPerPage"
            :per-page-label="tr('perPage', 'Rows per page')"
        />
    </div>
</template>
