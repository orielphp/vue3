<script setup lang="ts">
import { ChevronDown, ChevronsUpDown, ChevronUp, ListFilter, X } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { Badge } from "@/components/ui/badge";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
    type TableFilterState,
    type TableSearchState,
    type TableSortState,
    useOrielTableState,
} from "../composables/orielTableState";
import { type RowActionNode, substituteRowActionKey } from "../lib/rowActions";
import OrielAction from "./OrielAction.vue";
import OrielActionGroup from "./OrielActionGroup.vue";

// The sentinel value for a filter's "Any" option: the vendored select forbids
// an empty item value, so this stands in for "no selection" and maps back to
// clearing the filter.
const ANY_VALUE = "__any";

// Compact base utilities for a row action button, denser than the default
// action so several fit on a row. An uncolored action also reads as a quiet
// ghost surface (ADR-0012 amendment A3): the vendored default variant is solid,
// so the ghost utilities override it through OrielAction's class passthrough,
// with no size or variant author API. An explicit color keeps its own surface,
// and the vendored destructive variant is already a soft destructive, so a
// danger row action stays soft without extra work.
const ROW_ACTION_BASE = "h-7 gap-1 px-2 text-xs";
const ROW_ACTION_GHOST = "bg-transparent text-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted/50";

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

// The node owned chrome strings, resolved on the server and carried on the wire
// (ADR-0014). Each is optional so the renderer can fall back to an English
// literal when a prop is absent, which is the tolerance the protocol grants a
// missing prop rather than a normal path.
interface TableTranslations {
    perPage?: string;
    search?: string;
    filters?: string;
    filterAny?: string;
    filtersReset?: string;
    clearFilters?: string;
    removeFilter?: string;
    actions?: string;
    filteredEmptyHeading?: string;
    filteredEmptyDescription?: string;
    filteredEmptyReset?: string;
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
// filtered empty state.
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

// One chip per active filter, labelled "{Filter label}: {Option label}" from
// the filter object already on the wire (ADR-0012 amendment A2).
const activeFilterChips = computed(() =>
    filters.value
        .filter((filter) => (filter.value ?? "") !== "")
        .map((filter) => ({
            name: filter.name,
            label: filter.label,
            optionLabel: filter.options.find((option) => option.value === filter.value)?.label ?? filter.value ?? "",
        })),
);

// The accessible label for a chip's remove control, interpolating the localized
// "Remove :label filter" template with the chip's text.
function removeFilterAria(chip: { label: string; optionLabel: string }): string {
    return tr("removeFilter", "Remove :label filter").replace(":label", `${chip.label}: ${chip.optionLabel}`);
}

// A no-results state is distinct from the true empty state (ADR-0012 D6): it
// appears when a search or a filter is active but matched nothing, and it offers
// a reset.
const isFiltered = computed(() => (props.search?.value ?? "") !== "" || activeFilterCount.value > 0);

function onFilter(name: string, value: unknown): void {
    const selected = String(value);

    setFilter(name, selected === ANY_VALUE ? null : selected);
}

// An uncolored row action reads as a ghost; an explicit color keeps its surface.
function rowActionClass(action: RowActionNode): string {
    return action.props?.color === undefined ? `${ROW_ACTION_BASE} ${ROW_ACTION_GHOST}` : ROW_ACTION_BASE;
}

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
        <div
            v-if="search?.enabled || filters.length > 0"
            class="flex flex-wrap items-center gap-2 pb-4"
        >
            <div v-if="search?.enabled" data-slot="table-search" class="max-w-xs flex-1">
                <Input
                    :model-value="searchTerm"
                    type="search"
                    :placeholder="tr('search', 'Search')"
                    :aria-label="tr('search', 'Search')"
                    class="w-full"
                    @update:model-value="onSearchInput"
                />
            </div>

            <div class="ml-auto flex items-center gap-2" data-slot="table-toolbar-actions">
                <Popover v-if="filters.length > 0">
                    <PopoverTrigger as-child>
                        <Button variant="outline" size="sm" data-slot="table-filters-trigger">
                            <ListFilter class="size-4" />
                            {{ tr('filters', 'Filters') }}
                            <span
                                v-if="activeFilterCount > 0"
                                data-slot="table-filters-count"
                                class="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs text-primary-foreground"
                            >
                                {{ activeFilterCount }}
                            </span>
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent class="w-72" data-slot="table-filters">
                        <div class="flex flex-col gap-3">
                            <div v-for="filter in filters" :key="filter.name" class="flex flex-col gap-1.5">
                                <label class="text-sm font-medium">{{ filter.label }}</label>
                                <Select
                                    :model-value="filter.value ?? ANY_VALUE"
                                    @update:model-value="(value) => onFilter(filter.name, value)"
                                >
                                    <SelectTrigger class="w-full" :aria-label="filter.label">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem :value="ANY_VALUE">{{ tr('filterAny', 'Any') }}</SelectItem>
                                        <SelectItem
                                            v-for="option in filter.options"
                                            :key="option.value"
                                            :value="option.value"
                                        >
                                            {{ option.label }}
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <Button
                                v-if="activeFilterCount > 0"
                                variant="ghost"
                                size="sm"
                                data-slot="table-filters-reset"
                                @click="resetFilters"
                            >
                                {{ tr('filtersReset', 'Reset filters') }}
                            </Button>
                        </div>
                    </PopoverContent>
                </Popover>
            </div>
        </div>

        <div
            v-if="activeFilterChips.length > 0"
            class="flex flex-wrap items-center gap-2 pb-4"
            data-slot="table-active-filters"
        >
            <Badge
                v-for="chip in activeFilterChips"
                :key="chip.name"
                variant="secondary"
                class="gap-1 pr-1"
                data-slot="table-filter-chip"
            >
                <span>{{ chip.label }}: {{ chip.optionLabel }}</span>
                <button
                    type="button"
                    class="ml-0.5 inline-flex size-4 items-center justify-center rounded-full hover:bg-muted-foreground/20"
                    :aria-label="removeFilterAria(chip)"
                    data-slot="table-filter-chip-remove"
                    @click="setFilter(chip.name, null)"
                >
                    <X class="size-3" />
                </button>
            </Badge>
            <Button
                variant="ghost"
                size="sm"
                data-slot="table-clear-filters"
                @click="clearFilters"
            >
                {{ tr('clearFilters', 'Clear filters') }}
            </Button>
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
                        <TableCell v-if="hasRecordActions" data-slot="table-row-actions" class="text-right">
                            <div class="flex justify-end gap-2">
                                <template v-for="(action, index) in recordActions" :key="index">
                                    <OrielActionGroup
                                        v-if="action.type === 'action-group'"
                                        :node="substituteRowActionKey(action, row._key)"
                                        :class="`${ROW_ACTION_BASE} ${ROW_ACTION_GHOST} size-7 px-0`"
                                    />
                                    <OrielAction
                                        v-else
                                        v-bind="substituteRowActionKey(action, row._key).props"
                                        :class="rowActionClass(action)"
                                    />
                                </template>
                            </div>
                        </TableCell>
                    </TableRow>
                </template>
            </TableBody>
        </Table>

        <div v-if="pagination && pagination.total > 0" class="flex flex-wrap items-center justify-between gap-4 py-4">
            <div class="flex items-center gap-2 text-sm text-muted-foreground">
                <span>{{ tr('perPage', 'Rows per page') }}</span>
                <Select :model-value="String(pagination.perPage)" @update:model-value="onPerPage">
                    <SelectTrigger class="w-20" :aria-label="tr('perPage', 'Rows per page')">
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
